const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('factoryLedgerDesktop', {
  platform: process.platform,
  isDesktop: true,
});
