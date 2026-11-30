// Prints the API route table as Markdown (used in README). Run: npx tsx scripts/print-routes.ts
import { ROUTES } from '../functions/_lib/routes.js';

const who = (roles: typeof ROUTES[number][3]): string =>
  roles === 'public' ? 'Anyone' : roles === 'any' ? 'Any signed-in user' : roles === 'super' ? 'Super admin' : roles.map(role => role[0].toUpperCase() + role.slice(1)).join(', ');
console.log('| Method | Path | Who may call it |\n|---|---|---|');
for (const [method, pattern, , roles] of ROUTES) console.log(`| \`${method}\` | \`/api/${pattern}\` | ${who(roles)} |`);
