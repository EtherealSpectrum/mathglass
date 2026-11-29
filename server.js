const express = require('express');
const path = require('path');

const app = express();
const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = '0.0.0.0';

app.disable('x-powered-by');

app.get(['/', '/index.html'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'popup.html'));
});

app.use(express.static(__dirname, {
  index: false,
  etag: true,
  lastModified: true,
}));

app.use((_req, res) => {
  res.sendFile(path.join(__dirname, 'popup.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`MathGlass server listening on http://${HOST}:${PORT}`);
});
