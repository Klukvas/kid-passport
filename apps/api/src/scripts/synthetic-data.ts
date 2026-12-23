import { randomBytes, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { addToDate, todayIn } from '@kp/shared';
import { type Env } from '../core/config/env.js';
import {
  type FamilyCipher,
  type FamilyCryptoService,
} from '../core/crypto/family-crypto.service.js';
import { cipherSizeOf } from '../core/crypto/file-stream.js';
import { type PrismaService } from '../core/prisma/prisma.service.js';
import { type Storage } from '../core/storage/storage.js';
import { type Locale, type Role, type Sex } from '../generated/prisma/client.js';

export const SYNTHETIC_DOMAIN = 'synthetic.example';

interface Adult {
  login: string;
  name: string;
  role: Role;
  owner?: boolean;
  /** Days from today; negative is an expired term. */
  expiresInDays?: number;
}

interface Kid {
  firstName: string;
  lastName: string;
  /** A fixed date, or one computed from `turnsAdultInDays`. */
  birthDate?: string;
  turnsAdultInDays?: number;
  sex?: Sex;
  variant?: string;
  bloodGroup?: string;
  allergies?: [allergen: string, reaction: string, action: string][];
}

interface SyntheticFamily {
  locale: Locale;
  country: 'UA' | 'PL';
  timezone: string;
  name: string;
  paid: boolean;
  adults: Adult[];
  children: Kid[];
}

const FAMILIES: SyntheticFamily[] = [
  {
    locale: 'uk',
    country: 'UA',
    timezone: 'Europe/Kyiv',
    name: 'Родина Коваленків',
    paid: true,
    adults: [
      { login: 'olena', name: 'Олена', role: 'PARENT', owner: true },
      { login: 'taras', name: 'Тарас', role: 'PARENT' },
      { login: 'halyna', name: 'Бабуся Галина', role: 'RELATIVE' },
      { login: 'iryna', name: 'Няня Ірина', role: 'NANNY', expiresInDays: 90 },
      { login: 'oksana', name: 'Колишня няня Оксана', role: 'NANNY', expiresInDays: -10 },
    ],
    children: [
      {
        firstName: 'Софія',
        lastName: 'Коваленко',
        birthDate: '2021-03-15',
        sex: 'FEMALE',
        bloodGroup: 'A+',
        allergies: [
          ['Арахіс', 'Набряк обличчя, кропив’янка', 'Антигістамінний засіб, викликати 103'],
          ['Пеніцилін', 'Висип', 'Повідомити лікаря'],
        ],
      },
      {
        firstName: 'Анастасія-Вікторія Єлизавета',
        lastName: 'Коваленко-Гриневецька',
        birthDate: '2024-08-31',
        sex: 'FEMALE',
      },
      { firstName: 'Ярема', lastName: 'Коваленко', birthDate: '2020-02-29', sex: 'MALE' },
    ],
  },
  {
    locale: 'pl',
    country: 'PL',
    timezone: 'Europe/Warsaw',
    name: 'Rodzina Wiśniewskich',
    paid: false,
    adults: [
      { login: 'katarzyna', name: 'Katarzyna', role: 'PARENT', owner: true },
      { login: 'pawel', name: 'Paweł', role: 'PARENT' },
      { login: 'grazyna', name: 'Babcia Grażyna', role: 'RELATIVE' },
    ],
    children: [
      {
        firstName: 'Zofia',
        lastName: 'Wiśniewska',
        birthDate: '2025-06-30',
        sex: 'FEMALE',
        variant: '6w1',
        allergies: [['Białko mleka krowiego', 'Ból brzucha', 'Mieszanka bez mleka']],
      },
      { firstName: 'Łukasz', lastName: 'Wiśniewski', birthDate: '2018-11-02', sex: 'MALE' },
    ],
  },
  {
    locale: 'pl',
    country: 'PL',
    timezone: 'Europe/Warsaw',
    name: 'Rodzina Dąbrowskich-Szczęśniak',
    paid: true,
    adults: [{ login: 'malgorzata', name: 'Małgorzata', role: 'PARENT', owner: true }],
    children: [
      {
        firstName: 'Maksymilian Świętosław Józef',
        lastName: 'Dąbrowski-Szczęśniak',
        // Always a few weeks short of 18, so the coming-of-age flow has someone to act on.
        turnsAdultInDays: 28,
        sex: 'MALE',
        bloodGroup: 'O-',
      },
    ],
  },
];

/** Families with invented people, for development and end-to-end runs. */
export async function seedSynthetic(deps: {
  env: Env;
  prisma: PrismaService;
  crypto: FamilyCryptoService;
  storage: Storage;
}): Promise<{ families: number }> {
  if (deps.env.NODE_ENV === 'production') {
    throw new Error('synthetic data is refused in production');
  }
  const existing = await deps.prisma.user.count({
    where: { email: { endsWith: `@${SYNTHETIC_DOMAIN}` } },
  });
  if (existing > 0) return { families: 0 };
  for (const family of FAMILIES) await seedFamily(deps, family);
  return { families: FAMILIES.length };
}

async function seedFamily(
  { prisma, crypto, storage }: Parameters<typeof seedSynthetic>[0],
  spec: SyntheticFamily,
): Promise<void> {
  const familyId = randomUUID();
  const today = todayIn(spec.timezone, new Date());
  const date = (value: string) => new Date(`${value}T00:00:00Z`);
  const inDays = (days: number) => date(addToDate(today, { days }));
  const text = spec.locale === 'uk' ? UK : PL;

  await prisma.family.create({ data: { id: familyId, billingRef: randomUUID() } });
  const cipher = await crypto.createKey(familyId);
  const seal = sealer(cipher);
  await prisma.family.update({
    where: { id: familyId },
    data: { nameEnc: seal('families', 'nameEnc', familyId, spec.name) },
  });
  if (spec.paid) {
    await prisma.familyEntitlement.create({
      data: { familyId, planKey: 'family', accessUntil: inDays(365) },
    });
  }

  const memberships: { id: string; userId: string; role: Role; isOwner: boolean }[] = [];
  for (const adult of spec.adults) {
    const userId = randomUUID();
    const id = randomUUID();
    await prisma.user.create({
      data: {
        id: userId,
        email: `${adult.login}@${SYNTHETIC_DOMAIN}`,
        locale: spec.locale,
        timezone: spec.timezone,
      },
    });
    await prisma.membership.create({
      data: {
        id,
        familyId,
        userId,
        role: adult.role,
        isOwner: adult.owner ?? false,
        expiresAt: adult.expiresInDays === undefined ? null : inDays(adult.expiresInDays),
        displayNameEnc: seal('memberships', 'displayNameEnc', id, adult.name),
      },
    });
    memberships.push({ id, userId, role: adult.role, isOwner: adult.owner ?? false });
  }

  const parents = memberships.filter((m) => m.role === 'PARENT');
  const owner = parents.find((m) => m.isOwner)!.userId;
  for (const parent of parents) {
    for (const kind of ['HEALTH_DATA', 'DOCUMENTS'] as const) {
      await prisma.consent.create({
        data: {
          id: randomUUID(),
          familyId,
          userId: parent.userId,
          kind,
          textVersion: 'draft-1',
          locale: spec.locale,
        },
      });
    }
  }

  const doctorId = randomUUID();
  await prisma.doctor.create({
    data: {
      id: doctorId,
      familyId,
      nameEnc: seal('doctors', 'nameEnc', doctorId, text.doctor),
      specialtyEnc: seal('doctors', 'specialtyEnc', doctorId, text.specialty),
      clinicEnc: seal('doctors', 'clinicEnc', doctorId, text.clinic),
      phoneEnc: seal('doctors', 'phoneEnc', doctorId, text.phone),
      addressEnc: seal('doctors', 'addressEnc', doctorId, text.address),
    },
  });
  for (const [position, [relationKey, name]] of text.contacts.entries()) {
    const id = randomUUID();
    await prisma.emergencyContact.create({
      data: {
        id,
        familyId,
        relationKey,
        position,
        nameEnc: seal('emergency_contacts', 'nameEnc', id, name),
        phoneEnc: seal('emergency_contacts', 'phoneEnc', id, text.phone),
      },
    });
  }

  for (const [index, kid] of spec.children.entries()) {
    const childId = randomUUID();
    const birthDate =
      kid.birthDate ?? addToDate(addToDate(today, { days: kid.turnsAdultInDays! }), { years: -18 });
    const firstBirthday = addToDate(birthDate, { years: 1 });
    await prisma.child.create({
      data: {
        id: childId,
        familyId,
        firstNameEnc: seal('children', 'firstNameEnc', childId, kid.firstName),
        lastNameEnc: seal('children', 'lastNameEnc', childId, kid.lastName),
        birthDate: date(birthDate),
        sex: kid.sex,
        calendarCountry: spec.country,
        calendarVariant: kid.variant,
        ...(kid.bloodGroup && {
          bloodGroupEnc: seal('children', 'bloodGroupEnc', childId, kid.bloodGroup),
          bloodConsentUserId: owner,
          bloodGroupSetAt: new Date(),
        }),
        // Explicit order: the first child is the writable one on the free plan.
        createdAt: new Date(Date.now() - (spec.children.length - index) * 1000),
      },
    });
    const row = () => ({ id: randomUUID(), familyId, childId, consentUserId: owner });
    for (const [position, [allergen, reaction, action]] of (kid.allergies ?? []).entries()) {
      const base = row();
      await prisma.allergy.create({
        data: {
          ...base,
          position,
          allergenEnc: seal('allergies', 'allergenEnc', base.id, allergen),
          reactionEnc: seal('allergies', 'reactionEnc', base.id, reaction),
          actionEnc: seal('allergies', 'actionEnc', base.id, action),
        },
      });
    }
    if (index > 0) continue;

    const medication = row();
    await prisma.medication.create({
      data: {
        ...medication,
        nameEnc: seal('medications', 'nameEnc', medication.id, text.medication),
        dosageEnc: seal('medications', 'dosageEnc', medication.id, text.dosage),
      },
    });
    const condition = row();
    await prisma.healthCondition.create({
      data: {
        ...condition,
        textEnc: seal('health_conditions', 'textEnc', condition.id, text.condition),
      },
    });
    for (const [days, time] of [
      [-40, '10:00'],
      [2, '09:30'],
    ] as const) {
      const visit = row();
      await prisma.visit.create({
        data: {
          ...visit,
          doctorId,
          visitOn: inDays(days),
          visitTime: time,
          reasonEnc: seal('visits', 'reasonEnc', visit.id, text.reason),
          prescriptionsEnc: seal('visits', 'prescriptionsEnc', visit.id, text.prescription),
        },
      });
    }
    await prisma.vaccineRecord.create({
      data: {
        ...row(),
        doseKey: `${spec.country}-MMR-1`,
        // Date not given when the child is younger than the usual age for the dose.
        doneOn: firstBirthday <= today ? date(firstBirthday) : null,
      },
    });
    const custom = row();
    await prisma.vaccineRecord.create({
      data: {
        ...custom,
        customNameEnc: seal('vaccine_records', 'customNameEnc', custom.id, text.customVaccine),
      },
    });

    const sizeId = randomUUID();
    await prisma.sizeEntry.create({
      data: {
        id: sizeId,
        familyId,
        childId,
        kind: 'SHOES',
        valueEnc: seal('size_entries', 'valueEnc', sizeId, '27'),
      },
    });
    const relative = memberships.find((m) => m.role === 'RELATIVE');
    for (const [position, title] of text.gifts.entries()) {
      const giftId = randomUUID();
      await prisma.giftItem.create({
        data: {
          id: giftId,
          familyId,
          childId,
          position,
          titleEnc: seal('gift_items', 'titleEnc', giftId, title),
        },
      });
      if (position === 0 && relative) {
        await prisma.giftReservation.create({
          data: { giftId, familyId, membershipId: relative.id },
        });
      }
    }
    const activityId = randomUUID();
    await prisma.activity.create({
      data: {
        id: activityId,
        familyId,
        childId,
        weekday: 2,
        startTime: '17:00',
        endTime: '18:00',
        titleEnc: seal('activities', 'titleEnc', activityId, text.activity),
        addressEnc: seal('activities', 'addressEnc', activityId, text.address),
      },
    });

    // One real encrypted file, so that downloads have something to serve.
    const fileId = randomUUID();
    const content = Buffer.from('%PDF-1.4\n% synthetic document\n%%EOF\n');
    const salt = new Uint8Array(randomBytes(32));
    const storageKey = randomUUID();
    await storage.put(storageKey, cipher.encryptFile(fileId, salt, Readable.from([content])));
    await prisma.storedFile.create({
      data: {
        id: fileId,
        familyId,
        purpose: 'DOCUMENT',
        status: 'READY',
        storageKey,
        mimeType: 'application/pdf',
        plainSize: content.length,
        cipherSize: cipherSizeOf(content.length),
        salt,
      },
    });
    const documentId = randomUUID();
    await prisma.document.create({
      data: {
        id: documentId,
        familyId,
        childId,
        fileId,
        category: 'MEDICAL_CERTIFICATE',
        documentOn: inDays(-40),
        titleEnc: seal('documents', 'titleEnc', documentId, text.document),
        consentUserId: owner,
      },
    });
    await prisma.family.update({
      where: { id: familyId },
      data: { storageBytes: content.length },
    });
  }
}

const sealer =
  (cipher: FamilyCipher) => (table: string, column: string, rowId: string, v: string) =>
    cipher.encrypt({ table, column, rowId }, v);

interface Texts {
  doctor: string;
  specialty: string;
  clinic: string;
  address: string;
  phone: string;
  contacts: [relationKey: string, name: string][];
  medication: string;
  dosage: string;
  condition: string;
  reason: string;
  prescription: string;
  customVaccine: string;
  gifts: string[];
  activity: string;
  document: string;
}

const UK: Texts = {
  doctor: 'Петренко Наталія Іванівна',
  specialty: 'Педіатр',
  clinic: 'Дитяча поліклініка №3',
  address: 'м. Київ, вул. Прикладна, 1',
  phone: '+380 00 000 00 00',
  contacts: [
    ['mother', 'Олена'],
    ['father', 'Тарас'],
  ],
  medication: 'Цетиризин',
  dosage: '5 крапель увечері',
  condition: 'Носить окуляри',
  reason: 'Плановий огляд',
  prescription: 'Вітамін D щодня',
  customVaccine: 'Від кліщового енцефаліту',
  gifts: ['Самокат із ручним гальмом', 'Набір конструктора'],
  activity: 'Плавання',
  document: 'Довідка після огляду',
};

const PL: Texts = {
  doctor: 'dr Żaneta Kołodziejczyk',
  specialty: 'Pediatra',
  clinic: 'Przychodnia Dziecięca „Jeżyk”',
  address: 'Warszawa, ul. Przykładowa 1',
  phone: '+48 000 000 000',
  contacts: [
    ['mother', 'Katarzyna'],
    ['father', 'Paweł'],
  ],
  medication: 'Cetyryzyna',
  dosage: '5 kropli wieczorem',
  condition: 'Nosi okulary',
  reason: 'Bilans zdrowia',
  prescription: 'Witamina D codziennie',
  customVaccine: 'Przeciw kleszczowemu zapaleniu mózgu',
  gifts: ['Hulajnoga', 'Klocki konstrukcyjne'],
  activity: 'Pływanie',
  document: 'Zaświadczenie po badaniu',
};
