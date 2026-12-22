import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve('dist/electron');
if (fs.existsSync(dir)) {
  for (const file of fs.readdirSync(dir)) {
    if (file.endsWith('.js')) {
      const from = path.join(dir, file);
      const to = path.join(dir, file.slice(0, -3) + '.cjs');
      if (fs.existsSync(to)) fs.unlinkSync(to);
      fs.renameSync(from, to);
    }
  }
}
