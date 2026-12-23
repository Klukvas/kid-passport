import {
  contactListSchema,
  contactSchema,
  createEmergencyLinkResponseSchema,
  emergencyCardSchema,
  emergencyLinkListSchema,
  emergencyLinkTokenSchema,
  type EmergencyCard,
  type EmergencyContact,
  type EmergencyLink,
} from '@kp/shared';
import { useQuery } from '@tanstack/react-query';
import { familyKey } from '../../core/access/persist';
import { api, queryClient } from '../../core/services';
import { childPath, familyPath } from '../child/data';
import { type LinkTtl } from '../../ui/QrCard';

export const cardQuery = (familyId: string, childId: string) => ({
  queryKey: familyKey(familyId, 'emergencyCard', childId),
  queryFn: (): Promise<EmergencyCard> =>
    api.request(`${childPath(familyId, childId)}/emergency-card`, {
      schema: emergencyCardSchema,
    }),
});

export const useCard = (familyId: string, childId: string) =>
  useQuery({ ...cardQuery(familyId, childId), enabled: Boolean(familyId) });

/**
 * Keeps the saved card true after an edit: the card must be right the next time it is opened
 * without a network, even if nobody opens it in between.
 */
export async function refreshCards(familyId: string, childIds: readonly string[]): Promise<void> {
  await Promise.all(
    childIds.map((childId) =>
      queryClient.fetchQuery({ ...cardQuery(familyId, childId), staleTime: 0 }).catch(() => null),
    ),
  );
}

export const contactsKey = (familyId: string) => familyKey(familyId, 'contacts');

export const useContacts = (familyId: string, enabled = true) =>
  useQuery({
    queryKey: contactsKey(familyId),
    queryFn: async (): Promise<EmergencyContact[]> =>
      (
        await api.request(`${familyPath(familyId)}/emergency-contacts`, {
          schema: contactListSchema,
        })
      ).contacts,
    enabled: enabled && Boolean(familyId),
  });

export async function saveContact(familyId: string, body: object, itemId?: string) {
  const base = `${familyPath(familyId)}/emergency-contacts`;
  await api.request(itemId ? `${base}/${itemId}` : base, {
    method: itemId ? 'PATCH' : 'POST',
    body,
    schema: contactSchema,
  });
  await queryClient.invalidateQueries({ queryKey: contactsKey(familyId) });
}

export async function deleteContact(familyId: string, itemId: string) {
  await api.request(`${familyPath(familyId)}/emergency-contacts/${itemId}`, { method: 'DELETE' });
  await queryClient.invalidateQueries({ queryKey: contactsKey(familyId) });
}

const linksPath = (familyId: string, childId: string) =>
  `${childPath(familyId, childId)}/emergency-links`;

/** `links` and `linkToken` are not persisted resources: a token never reaches the disk. */
const linksKey = (familyId: string, childId: string) => familyKey(familyId, 'links', childId);

export const isActive = (link: EmergencyLink, now: number) =>
  !link.revokedAt && Date.parse(link.expiresAt) > now;

export const useLinks = (familyId: string, childId: string, enabled: boolean) =>
  useQuery({
    queryKey: linksKey(familyId, childId),
    queryFn: async () => {
      const { links } = await api.request(linksPath(familyId, childId), {
        schema: emergencyLinkListSchema,
      });
      return links.map((link) => ({ ...link, active: isActive(link, Date.now()) }));
    },
    enabled: enabled && Boolean(familyId),
    // The openings counter is looked at right after somebody opened the page.
    staleTime: 0,
  });

export const useLinkAddress = (familyId: string, childId: string, linkId: string | undefined) =>
  useQuery({
    queryKey: familyKey(familyId, 'linkToken', linkId),
    queryFn: () =>
      api.request(`${linksPath(familyId, childId)}/${linkId}/token`, {
        schema: emergencyLinkTokenSchema,
      }),
    enabled: Boolean(familyId && linkId),
    staleTime: Infinity,
  });

export async function createLink(familyId: string, childId: string, ttl: LinkTtl) {
  const created = await api.request(linksPath(familyId, childId), {
    method: 'POST',
    body: { ttl },
    schema: createEmergencyLinkResponseSchema,
  });
  queryClient.setQueryData(familyKey(familyId, 'linkToken', created.id), {
    token: created.token,
    url: created.url,
  });
  await queryClient.invalidateQueries({ queryKey: linksKey(familyId, childId) });
  return created.id;
}

export async function revokeLink(familyId: string, childId: string, linkId: string) {
  await api.request(`${linksPath(familyId, childId)}/${linkId}`, { method: 'DELETE' });
  queryClient.removeQueries({ queryKey: familyKey(familyId, 'linkToken', linkId) });
  await queryClient.invalidateQueries({ queryKey: linksKey(familyId, childId) });
}
