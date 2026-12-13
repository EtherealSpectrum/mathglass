// Bootstraps ES2025/ES2026 polyfills inside the PDF.js Worker (and fake-worker fallback)
// before pdf.worker.min.mjs evaluates.
import './pdfjs-polyfills.js';
import * as pdfjsWorker from '../../lib/pdfjs/pdf.worker.min.mjs';

export const WorkerMessageHandler = pdfjsWorker.WorkerMessageHandler;
export default pdfjsWorker;
