import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createBookingsData } from '../src/data/bookingsData.js';
import { createPool } from '../src/data/db.js';
import { createLabsData } from '../src/data/labsData.js';
import { createSessionsData } from '../src/data/sessionsData.js';
import { createTeachersData } from '../src/data/teachersData.js';
import { createAuthService } from '../src/services/authService.js';
import { createBookingsService } from '../src/services/bookingsService.js';
import { createLabsService } from '../src/services/labsService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const lectures = JSON.parse(fs.readFileSync(path.join(__dirname, 'lectures.json'), 'utf8'));

function textResult(id, text, isError) {
  return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }], isError } };
}

export const tools = [
  {
    name: 'find_lecture',
    description: 'Use it when asked what a lecture covers.',
    inputSchema: {
      type: 'object',
      properties: { number: { type: 'integer', description: 'Lecture number, 1 to 12' } },
      required: ['number'],
    },
  },
  {
    name: 'list_lectures',
    description: 'List the number and title of every course lecture. Use it when asked what the course covers.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'lab_list',
    description: 'Lists all university labs with their seating capacity and hardware specifications.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'lab_availability',
    description: 'Lists the available 1-hour timeslots for a specific lab on a given date.',
    inputSchema: {
      type: 'object',
      properties: {
        labId: { type: 'integer', description: 'Numeric ID of the lab' },
        date: { type: 'string', description: 'Date in YYYY-MM-DD format' },
      },
      required: ['labId', 'date'],
    },
  },
  {
    name: 'lab_booking',
    description: 'Books a lab for a 1-hour timeslot on a date, refusing slots that are already booked.',
    inputSchema: {
      type: 'object',
      properties: {
        labId: { type: 'integer', description: 'Numeric ID of the lab' },
        date: { type: 'string', description: 'Date in YYYY-MM-DD format' },
        slotHour: { type: 'integer', description: 'Starting hour of the 1-hour slot (8 to 17)' },
      },
      required: ['labId', 'date', 'slotHour'],
    },
  },
];

function createDefaultServices() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not configured.');
  }
  const pool = createPool(databaseUrl);
  const labsData = createLabsData(pool);
  const teachersData = createTeachersData(pool);
  const sessionsData = createSessionsData(pool);
  const bookingsData = createBookingsData(pool);
  return {
    authService: createAuthService({ teachersData, sessionsData }),
    labsService: createLabsService({ labsData, bookingsData }),
    bookingsService: createBookingsService({ labsData, bookingsData }),
  };
}

export function createMcpHandler(injectedServices = null) {
  let services = injectedServices;

  function getServices() {
    if (!services) {
      services = createDefaultServices();
    }
    return services;
  }

  async function requireCaller(token) {
    const { authService } = getServices();
    const teacher = await authService.getTeacherForToken(token);
    if (!teacher) {
      throw new Error('Authentication required: set a valid MCP_TOKEN.');
    }
    return teacher;
  }

  return async function handle(msg, token = process.env.MCP_TOKEN) {
    if (msg.method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          protocolVersion: msg.params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'le-booker-mcp', version: '0.2.0' },
        },
      };
    }
    if (msg.method === 'notifications/initialized') {
      return null;
    }
    if (msg.method === 'tools/list') {
      return { jsonrpc: '2.0', id: msg.id, result: { tools } };
    }
    if (msg.method === 'tools/call') {
      const name = msg.params.name;
      const args = msg.params.arguments || {};

      if (name === 'find_lecture') {
        const lecture = lectures.find((l) => l.number === args.number);
        if (!lecture) {
          return textResult(msg.id, `There is no lecture ${args.number}. The course has lectures 1 to 12.`, true);
        }
        return textResult(msg.id, `Lecture ${lecture.number}: ${lecture.title}. Topics: ${lecture.topics}`, false);
      }
      if (name === 'list_lectures') {
        return textResult(msg.id, lectures.map((l) => `${l.number}. ${l.title}`).join('\n'), false);
      }

      if (name === 'lab_list') {
        try {
          const { labsService } = getServices();
          const labs = await labsService.listLabs();
          return textResult(msg.id, JSON.stringify(labs), false);
        } catch (err) {
          return textResult(msg.id, err.message, true);
        }
      }

      if (name === 'lab_availability') {
        try {
          const { labsService } = getServices();
          const details = await labsService.getLabDetails(args.labId, args.date);
          return textResult(msg.id, JSON.stringify(details), false);
        } catch (err) {
          return textResult(msg.id, err.message, true);
        }
      }

      if (name === 'lab_booking') {
        try {
          const teacher = await requireCaller(token);
          const { bookingsService } = getServices();
          const booking = await bookingsService.bookLab({
            labId: args.labId,
            teacherId: teacher.id,
            bookingDate: args.date,
            slotHour: args.slotHour,
          });
          return textResult(msg.id, JSON.stringify(booking), false);
        } catch (err) {
          return textResult(msg.id, err.message, true);
        }
      }

      return { jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: `Unknown tool: ${name}` } };
    }
    if (msg.id !== undefined) {
      return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Unknown method: ${msg.method}` } };
    }
    return null;
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const handle = createMcpHandler();
  const lines = readline.createInterface({ input: process.stdin });
  lines.on('line', async (line) => {
    console.error('got: ' + line);
    const reply = await handle(JSON.parse(line));
    if (reply) {
      process.stdout.write(JSON.stringify(reply) + '\n');
    }
  });
}
