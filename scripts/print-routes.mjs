// Prints the API route table as Markdown (used in README). Run: node scripts/print-routes.mjs
import { ROUTES } from '../functions/_lib/routes.js';

const who = roles => roles === 'public' ? 'Anyone' : roles === 'any' ? 'Any signed-in user' : roles === 'super' ? 'Super admin' : roles.map(r => r[0].toUpperCase() + r.slice(1)).join(', ');
console.log('| Method | Path | Who may call it |\n|---|---|---|');
for (const [method, pattern, , roles] of ROUTES) console.log(`| \`${method}\` | \`/api/${pattern}\` | ${who(roles)} |`);
