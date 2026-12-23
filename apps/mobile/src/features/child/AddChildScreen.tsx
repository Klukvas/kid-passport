import { meEntitlementsSchema } from '@kp/shared';
import { useQuery } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { BookOpen } from 'lucide-react-native';
import { ApiError } from '../../core/api/errors';
import { useText } from '../../core/i18n/useText';
import { api } from '../../core/services';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Screen } from '../../ui/Screen';
import { useToast } from '../../ui/Toast';
import { CHILD_FIELDS, ChildFields, emptyChild, useChildForm } from './childFields';
import { createChild, useChildren, useFamily } from './data';
import { useSubmit } from './forms';
import { uploadPhoto } from './photo';
import { FormError, Gate, NoAccess } from './ui';
import { useState } from 'react';
import { type CreateChild } from '@kp/shared';
import { type Photo } from '../../core/native/camera';

/** Whether the plan leaves room for another child; unknown counts as yes, the server decides. */
function useChildLimitReached(familyId: string | undefined): boolean {
  const children = useChildren(familyId);
  const entitlements = useQuery({
    queryKey: ['me', 'entitlements'],
    queryFn: () => api.request('/me/entitlements', { schema: meEntitlementsSchema }),
  });
  const limit = entitlements.data?.families.find((f) => f.familyId === familyId)?.limits
    .activeChildren;
  const active = children.data?.filter((child) => child.status === 'ACTIVE').length ?? 0;
  return limit != null && active >= limit;
}

export function LimitState() {
  const { t } = useText();
  const router = useRouter();
  return (
    <EmptyState
      icon={BookOpen}
      title={t('plan:android.title')}
      text={t('children:limitText')}
      action={{
        label: t('actions.back'),
        onPress: () => (router.canGoBack() ? router.back() : router.replace('/')),
      }}
    />
  );
}

export function AddChildScreen() {
  const { t } = useText();
  const router = useRouter();
  const toast = useToast();
  const { family, unknown, query } = useFamily();
  const limit = useChildLimitReached(family?.familyId);
  // Once saved, the new child counts towards the limit: the form must not turn into the notice.
  const [saving, setSaving] = useState(false);
  const save = useSubmit(
    async ({ body, photo }: { body: CreateChild; photo: Photo | null }) => {
      const child = await createChild(family!.familyId, body);
      if (photo) {
        // The child exists now: a failed photo must not lead to a second one.
        await uploadPhoto(family!.familyId, child.id, photo).catch(() =>
          toast({ message: t('children:photoFailed'), tone: 'error' }),
        );
      }
      return child;
    },
    (child) => router.replace(`/child/${child.id}`),
    () => setSaving(false),
  );
  const form = useChildForm(emptyChild, save.error);
  const refused = save.error instanceof ApiError && save.error.code === 'PLAN_LIMIT';

  if (!unknown && !family) return <Redirect href="/(onboarding)/child" />;
  const blocked = (limit && !saving) || refused;

  const submit = () => {
    const body = form.body();
    if (!body) return;
    setSaving(true);
    save.submit({ body, photo: form.photo });
  };

  return (
    <Screen
      title={t('children:add')}
      back
      footer={
        family && !blocked ? (
          <Button
            label={t('actions.save')}
            loading={save.pending}
            loadingLabel={t('states.saving')}
            onPress={submit}
          />
        ) : null
      }
    >
      <Gate queries={family ? [] : [query]}>
        {() =>
          family && family.role !== 'PARENT' ? (
            <NoAccess />
          ) : blocked ? (
            <LimitState />
          ) : (
            <>
              <ChildFields form={form} />
              <FormError message={form.errors.formError(CHILD_FIELDS)} />
            </>
          )
        }
      </Gate>
    </Screen>
  );
}
