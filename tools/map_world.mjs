// Prints the frame of the top page's map (worldMap() in tools/components/map.mjs), for
// tools/build_home.py, which writes the top page in Python.
//
// Usage: node tools/map_world.mjs <label> <attributes> <body>

import { worldMap } from './components/map.mjs';

const [label, attrs, body] = process.argv.slice(2);
process.stdout.write(worldMap(label, attrs, body));
