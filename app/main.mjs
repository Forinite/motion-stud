// Desktop shell: keeps a writable copy of the studio in your user folder, runs it, and shows it.
import { app, BrowserWindow, Menu, Tray, nativeImage, shell, dialog } from 'electron'; import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const src = app.getAppPath(), data = path.join(app.getPath('userData'), 'studio'), PORT = 4870, url = `http://127.0.0.1:${PORT}/`;
const unpacked = m => path.dirname(path.join(src, 'node_modules', m));
function setup() {
  // program files are refreshed on every start; your episodes and schedule are never overwritten
  for (const d of ['engine', 'web', 'sounds', 'README.md', 'package.json']) fs.cpSync(path.join(src, d), path.join(data, d), { recursive: true });
  for (const d of ['episodes', 'channel']) { fs.mkdirSync(path.join(data, d), { recursive: true }); if (fs.existsSync(path.join(src, d))) fs.cpSync(path.join(src, d), path.join(data, d), { recursive: true, force: false }); }
  const voices = path.join(data, 'vendor/kokoro');
  if (!fs.existsSync(path.join(voices, 'node_modules'))) fs.cpSync(path.join(src, 'vendor/kokoro'), voices, { recursive: true });
  const bin = [unpacked('ffmpeg-static/ffmpeg'), unpacked(`ffprobe-static/bin/${process.platform}/${process.arch}/ffprobe`)].join(path.delimiter);
  Object.assign(process.env, { ELECTRON_RUN_AS_NODE: '1', STUDIO_APP: '1', PORT: String(PORT), STUDIO_KEYS: path.join(app.getPath('userData'), 'youtube-keys.json'), PATH: bin + path.delimiter + process.env.PATH });
  const mcp = { mcpServers: { 'motion-studio': { command: process.execPath, args: [path.join(data, 'engine/mcp.mjs')], env: { ELECTRON_RUN_AS_NODE: '1', STUDIO_BIN: bin } } } };
  fs.writeFileSync(path.join(data, 'mcp-config.json'), JSON.stringify(mcp, null, 2));
}
if (!app.requestSingleInstanceLock()) app.quit(); else app.whenReady().then(async () => {
  try { setup(); await import(pathToFileURL(path.join(data, 'engine/studio-next.mjs')).href); }
  catch (e) { dialog.showErrorBox('Motion Studio could not start', String(e.stack || e)); return app.quit(); }
  const win = new BrowserWindow({ width: 1280, height: 860, webPreferences: { sandbox: true } });
  win.webContents.setWindowOpenHandler(({ url: u }) => { if (u.startsWith('https://')) shell.openExternal(u); return { action: 'deny' }; });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Studio', click: () => win.loadURL(url) }, { label: 'Import and Schedule', click: () => win.loadURL(url + 'publish.html') },
    { label: 'Folders', submenu: [{ label: 'Open studio folder', click: () => shell.openPath(data) }, { label: 'Show MCP config', click: () => shell.showItemInFolder(path.join(data, 'mcp-config.json')) }] },
    { role: 'editMenu' }, { role: 'viewMenu' }]));
  // closing the window keeps the app in the tray so scheduled posts still go out
  let quitting = false; const show = () => { win.show(); win.restore(); win.focus(); };
  const icon = nativeImage.createFromBitmap(Buffer.alloc(32 * 32 * 4, Buffer.from([30, 30, 215, 255])), { width: 32, height: 32 });
  const tray = new Tray(icon); tray.setToolTip('Motion Studio'); tray.on('click', show);
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open', click: show }, { label: 'Start with Windows', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: i => app.setLoginItemSettings({ openAtLogin: i.checked }) }, { label: 'Quit', click: () => app.quit() }]));
  app.on('before-quit', () => { quitting = true; });
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); } });
  app.on('second-instance', show);
  win.loadURL(url);
});
