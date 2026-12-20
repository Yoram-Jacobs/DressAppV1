import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AccordionItem, AccordionTrigger, AccordionContent } from '@/components/ui/accordion';
import { Bell, Loader2, X, Plus, Check, ChevronDown, ChevronUp } from 'lucide-react';
import { labelForDressCode } from '@/lib/taxonomy';
import { useClosetStore } from '@/lib/useClosetStore';
import { Badge } from '@/components/ui/badge';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding)
    .replace(/\-/g, '+')
    .replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

const getWeekdayName = (day, locale) => {
  const days = {
    monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6, sunday: 0
  };
  const date = new Date(2026, 4, 24 + days[day.toLowerCase()]); // May 24, 2026 is a Sunday (0).
  return new Intl.DateTimeFormat(locale || 'en', { weekday: 'long' }).format(date);
};

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

export function SchedulerSettings() {
  const { t, i18n } = useTranslation();
  const { user, updateUserLocal } = useAuth();

  const [enabled, setEnabled] = useState(user?.scheduler_settings?.enabled || false);
  const [respectOccupation, setRespectOccupation] = useState(
    user?.scheduler_settings?.respect_occupation !== undefined
      ? Boolean(user.scheduler_settings.respect_occupation)
      : true
  );
  const [frequency, setFrequency] = useState(user?.scheduler_settings?.frequency || 'everyday');
  const [weekday, setWeekday] = useState(user?.scheduler_settings?.weekday || 'monday');
  const [time, setTime] = useState(user?.scheduler_settings?.time || '07:00');
  const [styleOption, setStyleOption] = useState(user?.scheduler_settings?.style_option || 'casual');
  const [description, setDescription] = useState(() => {
    const s = user?.scheduler_settings;
    if (!s) return '';
    if (s.description !== undefined) return s.description || '';
    if (s.style_option !== 'tags' && s.custom_style) return s.custom_style;
    return '';
  });
  const [selectedTags, setSelectedTags] = useState(() => {
    const fromSched = user?.scheduler_settings?.selected_tags;
    if (Array.isArray(fromSched) && fromSched.length > 0) return fromSched;
    if (user?.scheduler_settings?.style_option === 'tags' && user?.scheduler_settings?.custom_style) {
      return user.scheduler_settings.custom_style.split(',').map(s => s.trim()).filter(Boolean);
    }
    return [];
  });
  const [tagDraft, setTagDraft] = useState('');
  const [showClosetTags, setShowClosetTags] = useState(false);

  const isDirtyRef = useRef(false);
  const editVersionRef = useRef(0);
  const lastSavedJsonRef = useRef('');
  const userRef = useRef(user);
  userRef.current = user;

  const markDirty = () => {
    editVersionRef.current += 1;
    isDirtyRef.current = true;
  };

  // Sync state whenever user.scheduler_settings updates/loads
  useEffect(() => {
    if (!user?.scheduler_settings) return;
    // Never overwrite unsaved local edits while a user toggle/edit or save is pending
    if (isDirtyRef.current) {
      return;
    }
    const sched = user.scheduler_settings;
    const schedJson = JSON.stringify(sched);
    lastSavedJsonRef.current = schedJson;
    if (sched.enabled !== undefined) setEnabled(Boolean(sched.enabled));
    if (sched.respect_occupation !== undefined) setRespectOccupation(Boolean(sched.respect_occupation));
    if (sched.frequency) setFrequency(sched.frequency);
    if (sched.weekday) setWeekday(sched.weekday);
    if (sched.time) setTime(sched.time);
    if (sched.style_option) setStyleOption(sched.style_option);
    if (sched.description !== undefined) {
      setDescription(sched.description || '');
    } else if (sched.style_option !== 'tags' && sched.custom_style !== undefined) {
      setDescription(sched.custom_style || '');
    } else {
      setDescription('');
    }

    const fromSched = sched.selected_tags;
    if (Array.isArray(fromSched)) {
      if (fromSched.length > 0) {
        setSelectedTags(fromSched);
      } else if (sched.style_option === 'tags' && sched.custom_style) {
        setSelectedTags(sched.custom_style.split(',').map(s => s.trim()).filter(Boolean));
      } else {
        setSelectedTags([]);
      }
    } else if (sched.style_option === 'tags' && sched.custom_style) {
      setSelectedTags(sched.custom_style.split(',').map(s => s.trim()).filter(Boolean));
    }
    isDirtyRef.current = false;
  }, [user?.scheduler_settings]);

  const { items: closetItems } = useClosetStore({ prewarm: true });
  const availableClosetTags = React.useMemo(() => {
    const tagsSet = new Set();
    (closetItems || []).forEach(it => {
      (it?.tags || []).forEach(t => {
        const tr = String(t || '').trim();
        if (tr) tagsSet.add(tr);
      });
      (it?.custom_tags || []).forEach(t => {
        const tr = String(t || '').trim();
        if (tr) tagsSet.add(tr);
      });
    });
    return Array.from(tagsSet).sort((a, b) => a.localeCompare(b));
  }, [closetItems]);

  const addTag = (tagToAdd) => {
    const raw = String(tagToAdd || tagDraft).trim();
    if (!raw) return;
    const pieces = raw.split(',').map(s => s.trim()).filter(Boolean);
    setSelectedTags(prev => {
      const next = [...prev];
      pieces.forEach(p => {
        if (!next.some(t => t.toLowerCase() === p.toLowerCase())) {
          next.push(p);
        }
      });
      markDirty();
      latestStateRef.current.selectedTags = next;
      return next;
    });
    latestStateRef.current.tagDraft = '';
    setTagDraft('');
  };

  const removeTag = (tagToRemove) => {
    setSelectedTags(prev => {
      const next = prev.filter(t => t.toLowerCase() !== tagToRemove.toLowerCase());
      markDirty();
      latestStateRef.current.selectedTags = next;
      return next;
    });
  };
  const [pushSupported, setPushSupported] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const latestStateRef = useRef({
    enabled,
    respectOccupation,
    pushEnabled,
    frequency,
    weekday,
    time,
    styleOption,
    description,
    selectedTags,
    tagDraft,
  });
  latestStateRef.current = {
    enabled,
    respectOccupation,
    pushEnabled,
    frequency,
    weekday,
    time,
    styleOption,
    description,
    selectedTags,
    tagDraft,
  };

  useEffect(() => {
    if ('serviceWorker' in navigator && 'PushManager' in window) {
      setPushSupported(true);
      navigator.serviceWorker.ready.then((reg) => {
        reg.pushManager.getSubscription().then((sub) => {
          setPushEnabled(!!sub);
        });
      });
    }
  }, []);

  const handlePushToggle = async (checked) => {
    if (busy) return;

    setBusy(true);
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        toast.error(t('profile.pushNotSupported', { defaultValue: 'Push notifications are not supported on this device/browser.' }));
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      if (checked) {
        if ('Notification' in window && Notification.permission !== 'granted') {
          const permission = await Notification.requestPermission();
          if (permission !== 'granted') {
            toast.error(t('profile.pushPermissionDenied', { defaultValue: 'Notification permission was not granted by your browser.' }));
            return;
          }
        }
        let sub = await reg.pushManager.getSubscription();
        if (!sub) {
          const res = await api.getVapidKey();
          if (!res?.public_key) {
            throw new Error('VAPID public key unavailable on server');
          }
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(res.public_key),
          });
        }
        await api.subscribeWebPush(sub.toJSON());
        latestStateRef.current.pushEnabled = true;
        setPushEnabled(true);
        try {
          const updated = await api.patchMe({
            scheduler_settings: {
              ...(userRef.current?.scheduler_settings || {}),
              push_enabled: true,
            },
          });
          if (updated) {
            if (!isDirtyRef.current) {
              lastSavedJsonRef.current = JSON.stringify(updated.scheduler_settings || {});
            }
            updateUserLocal(updated);
          }
        } catch { /* non-fatal if push subscription itself succeeded */ }
        toast.success(t('profile.pushSubscribed', { defaultValue: 'Push notifications enabled.' }));
      } else {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await api.unsubscribeWebPush(sub.endpoint);
          await sub.unsubscribe();
        }
        latestStateRef.current.pushEnabled = false;
        setPushEnabled(false);
        try {
          const updated = await api.patchMe({
            scheduler_settings: {
              ...(userRef.current?.scheduler_settings || {}),
              push_enabled: false,
            },
          });
          if (updated) {
            if (!isDirtyRef.current) {
              lastSavedJsonRef.current = JSON.stringify(updated.scheduler_settings || {});
            }
            updateUserLocal(updated);
          }
        } catch { /* ignore */ }
        toast.success(t('profile.pushUnsubscribed', { defaultValue: 'Push notifications disabled.' }));
      }
    } catch (err) {
      console.error('[SchedulerSettings] push error:', err);
      toast.error(err?.message || t('profile.pushError', { defaultValue: 'Failed to update push notification settings.' }));
    } finally {
      setBusy(false);
    }
  };

  const [testingPush, setTestingPush] = useState(false);
  const handleSendTestPush = async () => {
    if (testingPush || busy) return;
    setTestingPush(true);
    try {
      const activeLang = (i18n.language || 'en').split('-')[0].toLowerCase();
      if (user?.preferred_language !== activeLang) {
        try {
          await api.patchMe({ preferred_language: activeLang });
          updateUserLocal({ preferred_language: activeLang });
        } catch { /* ignore */ }
      }
      await api.testWebPush({ language: activeLang, force: true });
      toast.success(t('profile.testPushSent', { defaultValue: 'Test alert sent! Check your notification tray.' }));
    } catch (err) {
      console.error('[SchedulerSettings] test push error:', err);
      toast.error(err?.response?.data?.detail || err?.message || t('profile.testPushFailed', { defaultValue: 'Failed to send test push alert.' }));
    } finally {
      setTestingPush(false);
    }
  };

  const save = useCallback(async (overrides = {}) => {
    const saveVersion = editVersionRef.current;
    const curState = latestStateRef.current;
    const curUser = userRef.current;

    setBusy(true);
    setSaved(false);
    try {
      let currentTags = overrides.selectedTags !== undefined ? overrides.selectedTags : [...curState.selectedTags];
      const draft = overrides.tagDraft !== undefined ? overrides.tagDraft : curState.tagDraft;
      const currentStyleOption = overrides.styleOption !== undefined ? overrides.styleOption : curState.styleOption;

      // If user typed in tagDraft without hitting Enter or +, capture it now
      if (draft && draft.trim()) {
        const drafts = draft.split(',').map(s => s.trim()).filter(Boolean);
        drafts.forEach(d => {
          if (!currentTags.some(t => t.toLowerCase() === d.toLowerCase())) {
            currentTags.push(d);
          }
        });
        latestStateRef.current.selectedTags = currentTags;
        latestStateRef.current.tagDraft = '';
        setSelectedTags(currentTags);
        setTagDraft('');
      }

      const tagsStr = currentTags.join(', ');
      const targetDescription = overrides.description !== undefined
        ? overrides.description
        : (overrides.customStyle !== undefined ? overrides.customStyle : curState.description);
      const effectiveCustom = targetDescription || (currentStyleOption === 'tags' ? tagsStr : '');
      const effectiveDressFor = currentStyleOption === 'custom'
        ? (targetDescription || 'casual')
        : currentStyleOption === 'tags'
          ? (tagsStr || 'casual')
          : currentStyleOption;
      const targetEnabled = overrides.enabled !== undefined ? overrides.enabled : curState.enabled;
      const targetRespectOccupation = overrides.respectOccupation !== undefined ? overrides.respectOccupation : curState.respectOccupation;
      const targetPushEnabled = overrides.pushEnabled !== undefined
        ? overrides.pushEnabled
        : (pushSupported ? curState.pushEnabled : Boolean(curUser?.scheduler_settings?.push_enabled));

      const schedPayload = {
        ...(curUser?.scheduler_settings || {}),
        enabled: targetEnabled,
        push_enabled: targetPushEnabled,
        frequency: overrides.frequency !== undefined ? overrides.frequency : curState.frequency,
        weekday: overrides.weekday !== undefined ? overrides.weekday : curState.weekday,
        time: overrides.time !== undefined ? overrides.time : curState.time,
        style_option: currentStyleOption,
        description: targetDescription,
        custom_style: effectiveCustom,
        selected_tags: currentTags,
        style_dress_for: effectiveDressFor,
        respect_occupation: targetRespectOccupation,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      };

      const activeLang = (i18n.language || 'en').split('-')[0].toLowerCase();
      const patchData = {
        scheduler_settings: schedPayload,
      };
      if (curUser?.preferred_language !== activeLang) {
        patchData.preferred_language = activeLang;
      }

      const updated = await api.patchMe(patchData);
      // Only clear dirty state and sync back into user if no newer local toggle/edit occurred in flight
      if (editVersionRef.current === saveVersion) {
        lastSavedJsonRef.current = JSON.stringify(updated.scheduler_settings || schedPayload);
        isDirtyRef.current = false;
        updateUserLocal(updated);
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      if (!overrides?.silent) {
        toast.success(t('profile.aiStylistSchedulerSettingsUpdated', { defaultValue: 'AI Stylist Scheduler settings updated.' }));
      }
      return updated;
    } catch (err) {
      console.error('[SchedulerSettings] save error:', err);
      toast.error(err?.response?.data?.detail || err?.message || t('common.error', { defaultValue: 'Failed to save changes.' }));
    } finally {
      setBusy(false);
    }
  }, [pushSupported, updateUserLocal, t, i18n.language]);

  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    const handleSaveFull = (e) => {
      const isDirty = isDirtyRef.current || Boolean(latestStateRef.current.tagDraft.trim());
      if (isDirty) {
        const p = saveRef.current({ silent: true });
        if (e?.detail?.promises && Array.isArray(e.detail.promises)) {
          e.detail.promises.push(p);
        }
      }
    };
    window.addEventListener('dressapp:save-full-profile', handleSaveFull);
    return () => window.removeEventListener('dressapp:save-full-profile', handleSaveFull);
  }, []);

  const autoSaveTimerRef = useRef(null);

  useEffect(() => {
    if (!isDirtyRef.current) return;

    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }

    autoSaveTimerRef.current = setTimeout(() => {
      if (isDirtyRef.current) {
        saveRef.current({ silent: true });
      }
    }, 800);

    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, [enabled, respectOccupation, frequency, weekday, time, styleOption, description, selectedTags]);

  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
      if (isDirtyRef.current) {
        saveRef.current({ silent: true });
      }
    };
  }, []);

  return (
    <AccordionItem
      value="scheduler"
      className="p-3 border border-border rounded-[12px] bg-white overflow-hidden shadow-sm hover:shadow-[0_4px_20px_-4px_rgba(0,0,0,0.08)] hover:border-primary-brand hover:bg-primary-shadow transition-all duration-300"
      id="scheduler-settings-section"
    >
      <AccordionTrigger className="hover:no-underline focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none py-0">
        <div className="flex items-center gap-4 text-start">
          <div className="p-2.5 rounded-xl bg-[hsl(343_85%_96%)] text-[hsl(343_85%_58%)] dark:bg-[hsl(343_30%_18%)] dark:text-[hsl(343_85%_72%)] shrink-0 transition-transform duration-200">
            <Bell className="h-5 w-5" />
          </div>
          <div>
            <span className="text-[13px] font-bold block text-dark-brand">
              {t('profile.schedulerPushReminders', { defaultValue: 'Scheduler & Push' })}
            </span>
            <span className="text-[11px] text-text-brand font-semibold block normal-case">
              {t('profile.schedulerDesc', { defaultValue: 'Daily outfit proposals, push alerts, and scheduling options' })}
            </span>
          </div>
        </div>
      </AccordionTrigger>
      <AccordionContent className="border-t border-border space-y-2.5 pt-3 pb-0 mt-2.5">
        <div className="flex items-center justify-between gap-3 p-2.5 bg-yellow-shadow rounded-[12px] border border-border shadow-sm text-start">
          <div className="space-y-0.5">
            <div className="font-semibold text-[13px] text-dark-brand">{t('profile.enableSchedulerProposals', { defaultValue: 'Enable Scheduler Proposals' })}</div>
            <div className="text-[11px] text-text-brand font-semibold text-start">
              {t('profile.receivePushReminders', { defaultValue: 'Receive customized daily outfit proposals.' })}
              <span className="ms-1.5 text-[11px] text-primary-brand font-medium">
                {t('profile.schedulerCreditNote', { defaultValue: 'Each daily proposal consumes 1 AI credit.' })}
              </span>
            </div>
          </div>
          <Switch
            checked={enabled}
            onCheckedChange={(val) => {
              markDirty();
              latestStateRef.current.enabled = val;
              setEnabled(val);
            }}
            data-testid="scheduler-enabled-switch"
          />
        </div>
        {enabled && (
          <div className="space-y-2.5 text-start">
            <div className="flex items-center justify-between gap-3 p-2.5 bg-yellow-shadow rounded-[12px] border border-border shadow-sm text-start">
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-[13px] text-dark-brand">
                    {t('profile.enableOccupation', { defaultValue: 'Match to Occupation' })}
                  </span>
                  {user?.occupation ? (
                    <Badge variant="secondary" className="px-2 py-0 rounded-full text-[11px] font-semibold bg-primary-brand/10 text-primary-brand border border-primary-brand/20">
                      {t('profile.currentOccupation', { defaultValue: 'Current' })}: {user.occupation}
                    </Badge>
                  ) : (
                    <span className="text-[11px] text-text-brand italic">
                      ({t('profile.noOccupationSet', { defaultValue: 'No occupation set in profile' })})
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-text-brand font-semibold text-start">
                  {t('profile.enableOccupationDesc', { defaultValue: "Tailor outfit recommendations to your job's demands (e.g., tailored suits for lawyers, rugged workwear for construction builders)." })}
                </div>
              </div>
              <Switch
                checked={respectOccupation}
                onCheckedChange={(val) => {
                  markDirty();
                  latestStateRef.current.respectOccupation = val;
                  setRespectOccupation(val);
                }}
                data-testid="scheduler-respect-occupation-switch"
              />
            </div>
            <div className={`grid grid-cols-1 gap-3 ${['on_weekday', 'twice_a_week', 'three_times_a_week'].includes(frequency) ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'}`}>
              <div className="">
                <Label htmlFor="s-freq">{t('profile.notificationFrequency', { defaultValue: 'Frequency' })}</Label>
                <Select
                  value={frequency}
                  onValueChange={(val) => {
                    markDirty();
                    latestStateRef.current.frequency = val;
                    setFrequency(val);
                  }}
                >
                  <SelectTrigger id="s-freq"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="everyday">{t('profile.everyday', { defaultValue: 'Everyday' })}</SelectItem>
                    <SelectItem value="every_other_day">{t('profile.everyOtherDay', { defaultValue: 'Every Other Day' })}</SelectItem>
                    <SelectItem value="three_times_a_week">{t('profile.threeTimesAWeek', { defaultValue: 'Three Times a Week' })}</SelectItem>
                    <SelectItem value="twice_a_week">{t('profile.twiceAWeek', { defaultValue: 'Twice a Week' })}</SelectItem>
                    <SelectItem value="on_weekday">{t('profile.onWeekday', { defaultValue: 'On Weekday' })}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {['on_weekday', 'twice_a_week', 'three_times_a_week'].includes(frequency) && (
                <div className="">
                  <Label htmlFor="s-day">{t('profile.chooseDay', { defaultValue: 'Choose Day' })}</Label>
                  <Select
                    value={weekday}
                    onValueChange={(val) => {
                      markDirty();
                      latestStateRef.current.weekday = val;
                      setWeekday(val);
                    }}
                  >
                    <SelectTrigger id="s-day"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {WEEKDAYS.map((day) => (
                        <SelectItem key={day} value={day}>
                          {getWeekdayName(day, i18n.language)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="">
                <Label htmlFor="s-time">{t('profile.notificationTime', { defaultValue: 'Notification Time' })}</Label>
                <Input
                  id="s-time"
                  type="time"
                  value={time}
                  onChange={(e) => {
                    const val = e.target.value;
                    markDirty();
                    latestStateRef.current.time = val;
                    setTime(val);
                  }}
                />
              </div>
              <div className="">
                <Label htmlFor="s-style">{t('profile.styleDressFor', { defaultValue: 'Style / Dress For' })}</Label>
                <Select
                  value={styleOption}
                  onValueChange={(val) => {
                    markDirty();
                    latestStateRef.current.styleOption = val;
                    setStyleOption(val);
                  }}
                >
                  <SelectTrigger id="s-style"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="casual">{labelForDressCode('casual', t)}</SelectItem>
                    <SelectItem value="smart-casual">{labelForDressCode('smart-casual', t)}</SelectItem>
                    <SelectItem value="formal">{labelForDressCode('formal', t)}</SelectItem>
                    <SelectItem value="athletic">{labelForDressCode('athletic', t)}</SelectItem>
                    <SelectItem value="tags">{labelForDressCode('tags', t)}</SelectItem>
                    <SelectItem value="custom">{t('credits.custom', { defaultValue: 'Custom' })}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="s-description">{t('profile.schedulerDescription', { defaultValue: 'Description' })}</Label>
              <Textarea
                id="s-description"
                rows={2}
                value={description}
                onChange={(e) => {
                  const val = e.target.value;
                  markDirty();
                  latestStateRef.current.description = val;
                  setDescription(val);
                }}
                placeholder={t('profile.schedulerDescriptionPlaceholder', {
                  defaultValue: 'e.g. Always use short-sleeve T-shirts. Never use shorts with long-sleeve shirts.',
                })}
                className="mb-0"
                data-testid="scheduler-description-input"
              />
              <p className="text-[11px] text-text-brand">
                {t('profile.schedulerDescriptionDesc', {
                  defaultValue: 'Describe desired outfit combinations, sleeve lengths, or items to include or avoid.',
                })}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="s-tag-input">{t('profile.tags', { defaultValue: 'Tags' })}</Label>
              <div className="flex gap-2">
                <Input
                  id="s-tag-input"
                  value={tagDraft}
                  onChange={(e) => {
                    const val = e.target.value;
                    markDirty();
                    if (val.includes(',')) {
                      addTag(val);
                    } else {
                      latestStateRef.current.tagDraft = val;
                      setTagDraft(val);
                    }
                  }}
                  onBlur={() => {
                    if (tagDraft.trim()) {
                      addTag();
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
                      e.preventDefault();
                      addTag();
                    }
                  }}
                  placeholder={t('profile.tagsPlaceholder', { defaultValue: 'Type a tag and press Enter (e.g. Work, Summer, Solid)' })}
                  data-testid="scheduler-tag-input"
                />
                {tagDraft.trim() && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => addTag()}
                    className="rounded-lg px-3"
                    data-testid="scheduler-add-tag-btn"
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                )}
              </div>
              <p className="text-[11px] text-text-brand">
                {t('profile.tagsFilterDesc', {
                  defaultValue: 'Filter closet items with the selected tag(s) to combine and curate your daily suggested outfit.',
                })}
              </p>

              {/* Selected Tags Badges (compact single-line horizontal scroll) */}
              {selectedTags.length > 0 && (
                <div className="flex flex-nowrap gap-1 pt-1 overflow-x-auto pb-0.5">
                  {selectedTags.map((tag) => (
                    <Badge
                      key={tag}
                      variant="secondary"
                      className="shrink-0 whitespace-nowrap px-2 py-0.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1 bg-primary-brand/15 text-primary-brand border border-primary-brand/30"
                    >
                      <span>{tag}</span>
                      <button
                        type="button"
                        onClick={() => removeTag(tag)}
                        className="hover:text-destructive hover:scale-110 transition-transform"
                        aria-label={`Remove ${tag}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}

              {/* Available Closet Tags (collapsed by default; auto-filters while typing) */}
              {(() => {
                const unselected = availableClosetTags.filter(
                  (tg) => !selectedTags.some((st) => st.toLowerCase() === tg.toLowerCase())
                );
                if (unselected.length === 0) return null;
                const query = tagDraft.trim().toLowerCase();
                const filtered = query
                  ? unselected.filter((tg) => tg.toLowerCase().includes(query))
                  : unselected;
                const isOpen = showClosetTags || Boolean(query);

                return (
                  <div className="pt-0.5">
                    {!query && (
                      <button
                        type="button"
                        onClick={() => setShowClosetTags((prev) => !prev)}
                        className="inline-flex items-center gap-1 text-[11px] text-text-brand hover:text-primary-brand font-medium transition-colors"
                      >
                        <span>
                          {t('profile.availableTags', { defaultValue: 'From your closet:' })} ({unselected.length})
                        </span>
                        {isOpen ? (
                          <ChevronUp className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        )}
                      </button>
                    )}
                    {isOpen && filtered.length > 0 && (
                      <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto pt-1.5 pr-1">
                        {filtered.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => addTag(tag)}
                            className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-secondary/10 hover:bg-primary-brand/20 hover:text-primary-brand text-muted-foreground border border-border/80 transition-colors inline-flex items-center gap-1"
                          >
                            <Plus className="h-2.5 w-2.5 opacity-60" />
                            {tag}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        )}
        {pushSupported && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 p-2.5 bg-yellow-shadow rounded-[12px] border border-border shadow-sm text-start">
            <div className="space-y-0.5 flex-1 min-w-[180px]">
              <div className="font-semibold text-[13px] text-dark-brand">{t('profile.browserPushAlerts', { defaultValue: 'Push Alerts' })}</div>
              <div className="text-[11px] text-text-brand font-semibold text-start">{t('profile.receiveDirectBrowserAlerts', { defaultValue: 'Receive alerts on this device.' })}</div>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              {pushEnabled && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSendTestPush}
                  disabled={testingPush || busy}
                  className="rounded-lg h-7 px-2.5 text-xs border-primary-brand/40 text-primary-brand hover:bg-primary-brand/10 transition-colors inline-flex items-center gap-1.5"
                  data-testid="send-test-push-button"
                >
                  {testingPush ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Bell className="h-3 w-3" />
                  )}
                  <span>{t('profile.sendTestPushAlert', { defaultValue: 'Send Test Alert' })}</span>
                </Button>
              )}
              <Switch checked={pushEnabled} onCheckedChange={handlePushToggle} disabled={busy} />
            </div>
          </div>
        )}
        <div className="text-[11px] text-text-brand px-3 py-1.5 bg-white rounded-lg border border-primary-brand/60 text-start">
          {t('profile.phoneWarning', { defaultValue: '* Configure phone number under CONTACT to receive push alerts.' })}
        </div>
        <div className="flex justify-end items-center min-h-[32px]">
          {busy && (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground px-2.5 py-1 rounded-full bg-secondary/60 animate-in fade-in duration-200" data-testid="scheduler-autosave-indicator">
              <Loader2 className="h-3 w-3 animate-spin text-primary-brand" />
              <span>{t('common.saving', { defaultValue: 'Saving...' })}</span>
            </span>
          )}
          {saved && !busy && (
            <span className="inline-flex items-center gap-1.5 text-xs text-emerald-600 font-medium px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 animate-in fade-in duration-200" data-testid="scheduler-autosave-indicator">
              <Check className="h-3 w-3" />
              <span>{t('common.saved', { defaultValue: 'Saved' })}</span>
            </span>
          )}
        </div>
      </AccordionContent>
    </AccordionItem>
  );
}
