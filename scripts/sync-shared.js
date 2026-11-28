const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const source = path.join(root, 'shared');
const targets = ['logger', 'guard'].filter((dir) => fs.existsSync(path.join(root, dir)));

for (const target of targets) {
  const dest = path.join(root, target, 'shared');
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(source, dest, { recursive: true });
  console.log(`shared/ -> ${target}/shared/`);
}

if (process.argv.includes('--watch')) {
  console.log('watching shared/ for changes');
  let timer;
  fs.watch(source, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      for (const target of targets) {
        const dest = path.join(root, target, 'shared');
        fs.rmSync(dest, { recursive: true, force: true });
        fs.cpSync(source, dest, { recursive: true });
      }
      console.log(`synced at ${new Date().toLocaleTimeString()}`);
    }, 100);
  });
}
