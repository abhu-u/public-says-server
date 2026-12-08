import 'dotenv/config';
import mongoose from 'mongoose';
import readline from 'readline';
import AdminUser from '../models/AdminUser.js';
import { hashPassword, validatePasswordStrength } from '../utils/adminAuth.js';

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/public-says-v2';

function promptQuestion(rl, label, { hidden = false } = {}) {
  return new Promise((resolve) => {
    if (!hidden || !process.stdin.isTTY) {
      rl.question(label, (answer) => resolve(answer.trim()));
      return;
    }
    process.stdout.write(label);
    const stdin = process.stdin;
    stdin.resume();
    stdin.setRawMode(true);
    let value = '';
    const onData = (ch) => {
      const char = ch.toString('utf8');
      if (char === '\r' || char === '\n' || char === '\u0004') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        process.stdout.write('\n');
        resolve(value.trim());
      } else if (char === '\u0003') {
        stdin.setRawMode(false);
        process.exit(1);
      } else if (char === '\u007f' || char === '\b') {
        if (value.length > 0) value = value.slice(0, -1);
      } else {
        value += char;
      }
    };
    stdin.on('data', onData);
  });
}

async function run() {
  const forceReset = process.argv.includes('--reset');
  await mongoose.connect(MONGO_URI);

  const existingSuper = await AdminUser.findOne({ role: 'super_admin' });
  if (existingSuper && !forceReset) {
    console.log(
      `A Super Admin already exists (${existingSuper.email}). Pass --reset to rotate credentials or create another via /super-admin.`
    );
    await mongoose.disconnect();
    return;
  }

  let name = process.env.SUPER_ADMIN_NAME || '';
  let email = process.env.SUPER_ADMIN_EMAIL || '';
  let password = process.env.SUPER_ADMIN_PASSWORD || '';

  if (!name || !email || !password) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    if (!name) name = (await promptQuestion(rl, 'Super Admin Name [Super Admin]: ')) || 'Super Admin';
    if (!email) email = await promptQuestion(rl, 'Super Admin Email: ');
    if (!password) {
      password = await promptQuestion(
        rl,
        'Super Admin Password (min 10 chars, upper+lower+number+symbol): ',
        { hidden: true }
      );
    }
    rl.close();
  }

  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('A valid Super Admin email address is required.');
  }

  const strengthError = validatePasswordStrength(password);
  if (strengthError) {
    throw new Error(strengthError);
  }

  const passwordHash = hashPassword(password);

  if (existingSuper && forceReset) {
    existingSuper.name = name.trim();
    existingSuper.email = cleanEmail;
    existingSuper.passwordHash = passwordHash;
    existingSuper.isActive = true;
    existingSuper.failedLoginAttempts = 0;
    existingSuper.lockUntil = null;
    await existingSuper.save();
    console.log(`Updated Super Admin credentials for ${cleanEmail}.`);
  } else {
    const emailConflict = await AdminUser.findOne({ email: cleanEmail });
    if (emailConflict) {
      emailConflict.name = name.trim();
      emailConflict.role = 'super_admin';
      emailConflict.passwordHash = passwordHash;
      emailConflict.isActive = true;
      emailConflict.failedLoginAttempts = 0;
      emailConflict.lockUntil = null;
      await emailConflict.save();
      console.log(`Promoted ${cleanEmail} to Super Admin.`);
    } else {
      await AdminUser.create({
        name: name.trim(),
        email: cleanEmail,
        passwordHash,
        role: 'super_admin',
        isActive: true,
        createdBy: null,
      });
      console.log(`Created initial Super Admin account: ${cleanEmail}`);
    }
  }

  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error('Failed to bootstrap Super Admin:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
