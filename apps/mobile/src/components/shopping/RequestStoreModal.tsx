/**
 * apps/mobile/src/components/shopping/RequestStoreModal.tsx
 *
 * Lightweight modal allowing users to request a missing online store
 * via POST /api/v1/sizes/request-store.
 */

import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Lucide from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { misc } from '@mobile/lib/api';
import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, radii, spacing } from '@mobile/theme/tokens';

interface RequestStoreModalProps {
  visible: boolean;
  user: any;
  onClose: () => void;
}

export function RequestStoreModal({ visible, user, onClose }: RequestStoreModalProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const [storeName, setStoreName] = useState('');
  const [storeSite, setStoreSite] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    const name = storeName.trim();
    const site = storeSite.trim();
    if (!name || !site) {
      Alert.alert(
        t('common.error', { defaultValue: 'Error' }),
        t('shoppingHub.requestStoreValidation', {
          defaultValue: 'Please enter both the store name and website URL.',
        }),
      );
      return;
    }

    setSubmitting(true);
    try {
      await misc.requestStore({
        store_name: name,
        store_site: site,
        user_name: user?.display_name || user?.name || undefined,
        user_email: user?.email || undefined,
      });
      setStoreName('');
      setStoreSite('');
      onClose();
      Alert.alert(
        t('common.success', { defaultValue: 'Success' }),
        t('shoppingHub.requestStoreSuccess', {
          defaultValue: 'Store request sent! We will review it soon.',
        }),
      );
    } catch {
      Alert.alert(
        t('common.error', { defaultValue: 'Error' }),
        t('shoppingHub.requestStoreError', {
          defaultValue: 'Could not send store request. Please try again.',
        }),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <Lucide.Store size={18} color={colors.primary} />
              <Text style={[styles.title, { color: colors.foreground }]}>
                {t('shoppingHub.requestStoreTitle', { defaultValue: 'Request a Store' })}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
              <Lucide.X size={18} color={colors.mutedFg} />
            </TouchableOpacity>
          </View>

          <Text style={[styles.subtitle, { color: colors.mutedFg }]}>
            {t('shoppingHub.requestStoreDesc', {
              defaultValue: "Can't find your favorite store? Send us the link and we'll add it.",
            })}
          </Text>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.foreground }]}>
              {t('shoppingHub.storeNameLabel', { defaultValue: 'Store Name' })}
            </Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.secondary, borderColor: colors.border, color: colors.foreground },
              ]}
              value={storeName}
              onChangeText={setStoreName}
              placeholder="e.g. Castrol / Fox / Revolve"
              placeholderTextColor={colors.mutedFg}
            />
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.foreground }]}>
              {t('shoppingHub.storeUrlLabel', { defaultValue: 'Store Website' })}
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.secondary,
                  borderColor: colors.border,
                  color: colors.foreground,
                  textAlign: 'left',
                },
              ]}
              value={storeSite}
              onChangeText={setStoreSite}
              placeholder="https://www.revolve.com"
              placeholderTextColor={colors.mutedFg}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
          </View>

          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.cancelBtn, { borderColor: colors.border }]}
              onPress={onClose}
              disabled={submitting}
            >
              <Text style={[styles.cancelText, { color: colors.foreground }]}>
                {t('common.cancel', { defaultValue: 'Cancel' })}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.submitBtn, { backgroundColor: colors.primary }]}
              onPress={handleSubmit}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.submitText}>
                  {t('shoppingHub.sendRequest', { defaultValue: 'Send Request' })}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  card: {
    width: '100%',
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing.md + 2,
    gap: spacing.sm + 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.md,
  },
  subtitle: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    lineHeight: 17,
  },
  field: {
    gap: 4,
  },
  label: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
  },
  input: {
    height: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    fontFamily: fonts.body,
    fontSize: fontSizes.sm,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  cancelBtn: {
    flex: 1,
    height: 40,
    borderRadius: radii.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs + 1,
  },
  submitBtn: {
    flex: 1,
    height: 40,
    borderRadius: radii.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs + 1,
  },
});
