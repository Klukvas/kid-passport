import { createDoctorSchema, doctorListSchema, doctorSchema, type Doctor } from '@kp/shared';
import { useQuery } from '@tanstack/react-query';
import { familyKey } from '../../core/access/persist';
import { api, queryClient } from '../../core/services';
import { familyPath } from '../child/data';

export const useDoctors = (familyId: string, enabled = true) =>
  useQuery({
    queryKey: familyKey(familyId, 'doctors'),
    queryFn: async (): Promise<Doctor[]> =>
      (await api.request(`${familyPath(familyId)}/doctors`, { schema: doctorListSchema })).doctors,
    enabled: enabled && Boolean(familyId),
  });

export interface DoctorValues {
  name: string;
  specialty: string;
  clinic: string;
  phone: string;
  address: string;
}

export const DOCTOR_FIELDS = ['name', 'specialty', 'clinic', 'phone', 'address'] as const;
export const emptyDoctor: DoctorValues = {
  name: '',
  specialty: '',
  clinic: '',
  phone: '',
  address: '',
};
export const doctorSchemaFor = createDoctorSchema;

/** An empty phone is no phone, not a wrong one. */
export const doctorBody = (values: DoctorValues) => ({
  ...values,
  phone: values.phone.trim() || null,
});

const refresh = (familyId: string) =>
  queryClient.invalidateQueries({ queryKey: familyKey(familyId, 'doctors') });

export async function saveDoctor(familyId: string, body: object, itemId?: string): Promise<void> {
  const base = `${familyPath(familyId)}/doctors`;
  await api.request(itemId ? `${base}/${itemId}` : base, {
    method: itemId ? 'PATCH' : 'POST',
    body,
    schema: doctorSchema,
  });
  await refresh(familyId);
}

export async function deleteDoctor(familyId: string, itemId: string): Promise<void> {
  await api.request(`${familyPath(familyId)}/doctors/${itemId}`, { method: 'DELETE' });
  await refresh(familyId);
}
