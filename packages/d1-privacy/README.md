# @lorekit/d1-privacy

Export or delete everything an account owns, listed once.

```js
import { SCHEMA, exportAccount, deleteAccount, isDeleted } from '@lorekit/d1-privacy';

const TABLES = [
  { table: 'posts', column: 'owner_id' },
  { table: 'users', column: 'id' },
];
const archive = await exportAccount(env.DB, userId, TABLES);
await deleteAccount(env.DB, userId, TABLES); // { posts: 12, users: 1 }
await isDeleted(env.DB, userId); // true
```

Deletes run in one transaction in the order given, so list child tables before parents. If any delete fails, nothing is deleted. Table and column names must be plain identifiers.
