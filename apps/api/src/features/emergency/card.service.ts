import { Injectable } from '@nestjs/common';
import { emergencyCardView, type EmergencyCard } from '@kp/shared';
import { FamilyCryptoService } from '../../core/crypto/family-crypto.service.js';
import { ApiError } from '../../core/http/errors.js';
import { type MembershipContext } from '../../core/http/request.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import {
  bloodGroupOf,
  firstNameOf,
  loadAllergies,
  loadContacts,
  loadMedications,
} from './card-data.js';

@Injectable()
export class CardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
  ) {}

  async read({ familyId, role }: MembershipContext, childId: string): Promise<EmergencyCard> {
    const child = await this.prisma.child.findFirst({
      where: { id: childId, familyId },
      include: { photo: { select: { createdAt: true } } },
    });
    if (!child) throw new ApiError('NOT_FOUND');
    const cipher = await this.crypto.forFamily(familyId);
    const scope = { familyId, childId: child.id };
    const allergies = await loadAllergies(this.prisma, cipher, scope);
    const contacts = await loadContacts(this.prisma, cipher, scope);
    // A reduced card neither reads nor decrypts what it cannot show.
    const full = emergencyCardView(role) === 'full';
    const medications = full ? await loadMedications(this.prisma, cipher, scope) : null;
    // Only what this role sees: the row of the child also changes for hidden fields.
    const updated = [
      child.createdAt,
      ...(child.photo ? [child.photo.createdAt] : []),
      ...(full && child.bloodGroupSetAt ? [child.bloodGroupSetAt] : []),
      ...allergies.updated,
      ...contacts.updated,
      ...(medications?.updated ?? []),
    ];
    const base = {
      childId: child.id,
      firstName: firstNameOf(cipher, child),
      hasPhoto: child.photoFileId !== null,
      allergies: allergies.items,
      contacts: contacts.items,
      updatedAt: new Date(Math.max(...updated.map(Number))).toISOString(),
    };
    return medications
      ? {
          view: 'full',
          ...base,
          medications: medications.items,
          bloodGroup: bloodGroupOf(cipher, child),
        }
      : { view: 'reduced', ...base };
  }
}
