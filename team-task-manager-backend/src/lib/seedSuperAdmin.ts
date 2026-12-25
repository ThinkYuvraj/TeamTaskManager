import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';

export async function seedSuperAdmin() {
  const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SUPER_ADMIN_PASSWORD;
  const name = process.env.SUPER_ADMIN_NAME?.trim() || 'Super Admin';

  if (!email || !password) {
    return;
  }

  const existing = await User.findOne({ email });
  const passwordHash = await bcrypt.hash(password, 10);

  if (!existing) {
    await User.create({
      name,
      email,
      passwordHash,
      role: 'super_admin',
    });
    // eslint-disable-next-line no-console
    console.log(`Super Admin seeded (${email})`);
    return;
  }

  let changed = false;
  if (existing.role !== 'super_admin') {
    existing.role = 'super_admin';
    changed = true;
  }
  if (existing.name !== name) {
    existing.name = name;
    changed = true;
  }
  const passwordMatches = await bcrypt.compare(password, existing.passwordHash);
  if (!passwordMatches) {
    existing.passwordHash = passwordHash;
    changed = true;
  }

  if (changed) {
    await existing.save();
    // eslint-disable-next-line no-console
    console.log(`Super Admin synced (${email})`);
  } else {
    // eslint-disable-next-line no-console
    console.log(`Super Admin ready (${email})`);
  }
}
