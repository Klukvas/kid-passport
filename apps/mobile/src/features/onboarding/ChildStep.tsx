import { createFamilyResponseSchema, type CreateChild } from '@kp/shared';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { familyKey } from '../../core/access/persist';
import { useText } from '../../core/i18n/useText';
import { type Photo } from '../../core/native/camera';
import { api, meAccessQuery, queryClient } from '../../core/services';
import { useSession } from '../../core/session/useSession';
import { Button } from '../../ui/Button';
import { useToast } from '../../ui/Toast';
import { CHILD_FIELDS, ChildFields, emptyChild, useChildForm } from '../child/childFields';
import { useFamily } from '../child/data';
import { useSubmit } from '../child/forms';
import { uploadPhoto } from '../child/photo';
import { FormError, Note } from '../child/ui';
import { progress, saveProgress, stepAfter } from './progress';
import { StepScreen } from './Step';

/** The first child; the family around it is created without saying so. */
export function ChildStep() {
  const { t } = useText();
  const router = useRouter();
  const toast = useToast();
  const userId = useSession().user?.id ?? '';
  const { family } = useFamily();
  const current = progress.use();
  // Once saved, the new family must not redirect this screen away before it moves on.
  const [saving, setSaving] = useState(false);

  const save = useSubmit(
    async ({ body, photo }: { body: CreateChild; photo: Photo | null }) => {
      const created = await api.request('/families', {
        method: 'POST',
        body: { child: body },
        schema: createFamilyResponseSchema,
      });
      const familyId = created.family.id;
      const childId = created.child.id;
      const next = stepAfter('child');
      if (next && next !== 'child') {
        await saveProgress({ userId, familyId, childId, step: next }).catch(() => undefined);
      }
      queryClient.setQueryData(familyKey(familyId, 'children'), [created.child]);
      await queryClient.invalidateQueries(meAccessQuery);
      if (photo) {
        // The child exists now: a failed photo must not lead to a second one.
        await uploadPhoto(familyId, childId, photo).catch(() =>
          toast({ message: t('children:photoFailed'), tone: 'error' }),
        );
      }
      return next;
    },
    (next) => router.replace(next ? `/(onboarding)/${next}` : '/'),
    () => setSaving(false),
  );
  const form = useChildForm(emptyChild, save.error);

  if (family && !saving) {
    return <Redirect href={current ? `/(onboarding)/${current.step}` : '/add-child'} />;
  }

  const submit = () => {
    const body = form.body();
    if (!body) return;
    setSaving(true);
    save.submit({ body, photo: form.photo });
  };

  return (
    <StepScreen
      step="child"
      title={t('onboarding:childTitle')}
      back
      footer={
        <Button
          label={t('actions.next')}
          loading={save.pending}
          loadingLabel={t('states.saving')}
          onPress={submit}
        />
      }
    >
      <Note>{t('onboarding:childHint')}</Note>
      <ChildFields form={form} />
      <FormError message={form.errors.formError(CHILD_FIELDS)} />
    </StepScreen>
  );
}
