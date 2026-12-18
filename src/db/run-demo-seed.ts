import dotenv from 'dotenv';
import { ensureStructuralDefaults } from '../server/bootstrap.ts';
import { runDemoSeed } from './demo-seed.ts';

dotenv.config();

async function main() {
  await ensureStructuralDefaults();
  const res = await runDemoSeed();
  console.log(res.summary);
  process.exit(0);
}

main().catch((err) => {
  console.error('Demo seed failed:', err);
  process.exit(1);
});
