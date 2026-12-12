import { db } from './db/index.ts';
import { deploy } from './deploy/index.ts';
import { dev } from './dev/index.ts';
import { doctor } from './doctor.ts';
import { spec } from './spec/index.ts';

export const COMMANDS = [deploy, dev, db, spec, doctor];
