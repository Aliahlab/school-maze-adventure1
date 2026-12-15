// Jana migration game_config + soalan lalai daripada kod frontend (satu sumber kebenaran untuk peta).
// Guna: npm run gen:sql (menjana migration peta dan migration soalan lalai)
import { GRID_STRING, W, H, T, START, FINISH, CP_TILES, SPEED } from '../web/src/game/map.js';
import { DEFAULT_QUESTIONS } from '../web/src/game/questions.js';
const lit = s => "'" + String(s).replace(/'/g, "''") + "'";
// Guna: node scripts/gen-config-sql.mjs map|questions
const mode = process.argv[2] || 'map';
let out = `-- DIJANA oleh scripts/gen-config-sql.mjs (${mode}) — jangan sunting dengan tangan.\n`;
if (mode === 'map') out += `insert into public.game_config(id, w, h, tile, grid, start_x, start_y, finish_x, finish_y, checkpoints, speed)\nvalues (1, ${W}, ${H}, ${T},\n  ${lit(GRID_STRING)},\n  ${START.x}, ${START.y}, ${FINISH.x}, ${FINISH.y}, ${lit(JSON.stringify(CP_TILES))}::jsonb, ${SPEED})\non conflict (id) do update set w = excluded.w, h = excluded.h, tile = excluded.tile, grid = excluded.grid, start_x = excluded.start_x, start_y = excluded.start_y, finish_x = excluded.finish_x, finish_y = excluded.finish_y, checkpoints = excluded.checkpoints, speed = excluded.speed;\n\n`;
if (mode === 'questions') out += `insert into public.default_questions(idx, place, question, options, correct) values\n` +
  DEFAULT_QUESTIONS.map((q, i) => `  (${i}, ${lit(q.place)}, ${lit(q.q)}, array[${q.o.map(lit).join(', ')}], ${q.c})`).join(',\n') +
  `\non conflict (idx) do update set place = excluded.place, question = excluded.question, options = excluded.options, correct = excluded.correct;\n`;
process.stdout.write(out);
