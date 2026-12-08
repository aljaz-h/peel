import { getDbHandle } from './index';

const handle = getDbHandle();
console.log('Migrations applied cleanly to', handle.sqlite.name);
handle.sqlite.close();
