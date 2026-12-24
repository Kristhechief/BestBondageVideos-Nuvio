import 'dotenv/config';
import { closeDb } from './db.js';
import { getTags, performSync } from './sync.js';

const command = process.argv[2] || 'sync';

try {
  if (command === 'tags') {
    const tags = await getTags({ force: true });
    console.log(`Found ${tags.length} tags`);
    console.log(tags.map((tag) => `${tag.id}  ${tag.label}`).join('\n'));
  } else {
    const result = await performSync();
    console.log('Sync finished:', JSON.stringify(result, null, 2));
  }
} catch (error) {
  console.error('Failed:', error.message);
  process.exitCode = 1;
} finally {
  await closeDb();
}
