import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Pages and the desktop release must contain compiled web assets only.
function inspect(dir) {
  if (!lstatSync(dir).isDirectory()) throw Error('Expected a build directory.');
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink() || /^(?:\.git|\.github|ESPStub|node_modules|src)$|\.(?:[cm]?tsx?|vue|map)$/i.test(entry.name)) {
      throw Error('Unexpected source or link in web build. Refusing to publish.');
    }
    if (entry.isDirectory()) inspect(join(dir, entry.name));
  }
}

inspect(process.argv[2] ?? 'dist');
