import type { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';
import type { EventCategory } from '../types/domain';

export interface SeedConfig {
  adminEmail: string;
  adminPassword: string;
  adminName?: string;
  saltRounds?: number;
}

interface SampleEventSeed {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  daysFromNow: number;
  ticketPrice: number;
  seatsAvailable: number;
}

const SAMPLE_EVENTS: SampleEventSeed[] = [
  {
    code: 'EVT-CONCERT-01',
    name: 'Neon Horizons Live Tour',
    venue: 'Starlight Amphitheatre',
    category: 'concert',
    daysFromNow: 14,
    ticketPrice: 7500,
    seatsAvailable: 120,
  },
  {
    code: 'EVT-CONF-01',
    name: 'Global Cloud & AI Summit',
    venue: 'Metro Convention Center',
    category: 'conference',
    daysFromNow: 25,
    ticketPrice: 19900,
    seatsAvailable: 80,
  },
  {
    code: 'EVT-SPORTS-01',
    name: 'Premier Championship Finals',
    venue: 'National Sports Arena',
    category: 'sports',
    daysFromNow: 38,
    ticketPrice: 4500,
    seatsAvailable: 250,
  },
  {
    code: 'EVT-THEATRE-01',
    name: 'The Midnight Opera',
    venue: 'Grand Civic Theatre',
    category: 'theatre',
    daysFromNow: 52,
    ticketPrice: 9500,
    seatsAvailable: 60,
  },
  {
    code: 'EVT-CONCERT-02',
    name: 'Acoustic Sessions Unplugged',
    venue: 'Blue Note Lounge',
    category: 'concert',
    daysFromNow: 65,
    ticketPrice: 6000,
    seatsAvailable: 0,
  },
];

function futureDateDaysFromNow(days: number): Date {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(19, 0, 0, 0);
  return date;
}

export async function seedDatabase(prisma: PrismaClient, config: SeedConfig) {
  const email = config.adminEmail.trim().toLowerCase();
  if (!email) {
    throw new Error('ADMIN_EMAIL environment variable is required for seeding');
  }
  if (!config.adminPassword.trim()) {
    throw new Error('ADMIN_PASSWORD environment variable is required for seeding');
  }

  const adminName = config.adminName?.trim() || 'System Admin';
  const passwordHash = await bcrypt.hash(config.adminPassword, config.saltRounds ?? 10);

  const admin = await prisma.user.upsert({
    where: { email },
    update: {
      name: adminName,
      passwordHash,
      role: 'ADMIN',
    },
    create: {
      name: adminName,
      email,
      passwordHash,
      role: 'ADMIN',
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
    },
  });

  const events = [];
  for (const sample of SAMPLE_EVENTS) {
    const dateTime = futureDateDaysFromNow(sample.daysFromNow);
    const event = await prisma.event.upsert({
      where: { code: sample.code },
      update: {},
      create: {
        code: sample.code,
        name: sample.name,
        venue: sample.venue,
        category: sample.category,
        dateTime,
        ticketPrice: sample.ticketPrice,
        seatsAvailable: sample.seatsAvailable,
        totalSeats: sample.seatsAvailable,
      },
    });
    events.push(event);
  }

  return { admin, events };
}
