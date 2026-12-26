import { telegram } from '../src/gateway.js';
await telegram('setWebhook', { url: `${process.env.BASE_URL}/telegram`, secret_token: process.env.WEBHOOK_SECRET, allowed_updates: ['message', 'callback_query'], max_connections: 5 });
await telegram('setMyCommands', { commands: [
  { command: 'summary', description: 'Today’s sales, debts and stock' }, { command: 'undo', description: 'Take back the last thing I wrote' },
  { command: 'debts', description: 'Who owes you' }, { command: 'stock', description: 'What is left' },
  { command: 'book', description: 'Open your book as a page' }, { command: 'voice', description: 'Speak the evening summary, on or off' }, { command: 'help', description: 'What you can say' }] });
const { url, pending_update_count, last_error_message } = await telegram('getWebhookInfo');
console.log({ url, pending_update_count, last_error_message });
