// Copies the web build (../dist) into ./dist so electron-builder can package it.
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'dist');
if (!fs.existsSync(path.join(src, 'index.html'))) {
  console.error('No web build found at ../dist — build it first: npm --prefix .. run build');
  process.exit(1);
}
const dest = path.join(__dirname, 'dist');
fs.rmSync(dest, { recursive: true, force: true });
fs.cpSync(src, dest, { recursive: true });
console.log('Copied web build -> desktop/dist');
