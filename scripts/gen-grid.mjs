// Jana nilai grid untuk jadual game_config (server) daripada peta frontend.
import { GRID_STRING, W, H, T, START, FINISH, CP_TILES, SPEED } from '../web/src/game/map.js';
const mode = process.argv[2];
if (mode === 'ascii') { for (let y = 0; y < H; y++) console.log(GRID_STRING.slice(y * W, y * W + W).replace(/1/g, '#').replace(/0/g, '.')); }
else console.log(JSON.stringify({ w: W, h: H, tile: T, grid: GRID_STRING, start: START, finish: FINISH, checkpoints: CP_TILES, speed: SPEED }));
