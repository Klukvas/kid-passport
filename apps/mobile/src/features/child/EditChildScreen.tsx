import { childResponseSchema, type CreateChild } from '@kp/shared';
import { useRouter } from 'expo-router';
import { useText } from '../../core/i18n/useText';
import { api } from '../../core/services';
import { type Photo } from '../../core/native/camera';
import { Button } from '../../ui/Button';
import { Screen } from '../../ui/Screen';
import { useToast } from '../../ui/Toast';
import { CHILD_FIELDS, ChildFields, useChildForm, type ChildValues } from './childFields';
import { childPath, isDetail, refreshChildren, useChild, useFamily } from './data';
import { useSubmit } from './forms';
import { removePhoto, uploadPhoto, usePhoto } from './photo';
import { FormError, Gate, NoAccess, Note } from './ui';
import { refreshCards } from '../emergency/data';

export function EditChildScreen({ childId }: { childId: string }) {
  const { t } = useText();
  const { family, query } = useFamily();
  const { query: list, child } = useChild(family?.familyId, childId);

  if (family && family.role !== 'PARENT') {
    return (
      <Screen title={t('children:edit')} back>
        <NoAccess />
      </Screen>
    );
  }
  if (family && child && isDetail(child)) {
    return (
      <Form
        familyId={family.familyId}
        childId={childId}
        writable={child.writable}
        hasPhoto={child.hasPhoto}
        initial={{
          firstName: child.firstName,
          lastName: child.lastName ?? '',
          birthDate: child.birthDate,
          sex: child.sex ?? 'NONE',
          calendarCountry: child.calendarCountry ?? 'UA',
        }}
      />
    );
  }
  return (
    <Screen title={t('children:edit')} back>
      <Gate queries={[family ? list : query]}>{() => <Note>{t('errors:NOT_FOUND')}</Note>}</Gate>
    </Screen>
  );
}

function Form({
  familyId,
  childId,
  writable,
  hasPhoto,
  initial,
}: {
  familyId: string;
  childId: string;
  writable: boolean;
  hasPhoto: boolean;
  initial: ChildValues;
}) {
  const { t } = useText();
  const router = useRouter();
  const toast = useToast();
  const uri = usePhoto(familyId, childId, hasPhoto);
  const failed = () => toast({ message: t('children:photoFailed'), tone: 'error' });
  const upload = useSubmit(
    (photo: Photo) => uploadPhoto(familyId, childId, photo),
    undefined,
    failed,
  );
  const remove = useSubmit(() => removePhoto(familyId, childId), undefined, failed);
  const save = useSubmit(
    async (body: CreateChild) => {
      await api.request(childPath(familyId, childId), {
        method: 'PATCH',
        body,
        schema: childResponseSchema,
      });
      await refreshChildren(familyId);
      void refreshCards(familyId, [childId]);
    },
    () => {
      toast({ message: t('states.saved') });
      router.back();
    },
  );
  const form = useChildForm(() => initial, save.error);

  return (
    <Screen
      title={t('children:edit')}
      back
      footer={
        <Button
          label={t('actions.save')}
          disabled={!writable}
          loading={save.pending}
          loadingLabel={t('states.saving')}
          onPress={() => {
            const body = form.body();
            if (body) save.submit(body);
          }}
        />
      }
    >
      {writable ? null : <Note>{t('children:readOnlyHint')}</Note>}
      <ChildFields
        form={form}
        photoUri={uri}
        photoBusy={upload.pending || remove.pending}
        onPhoto={upload.submit}
        {...(hasPhoto ? { onRemovePhoto: () => remove.submit() } : {})}
      />
      <FormError message={form.errors.formError(CHILD_FIELDS)} />
    </Screen>
  );
}
