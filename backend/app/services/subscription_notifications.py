"""Subscription & trial pre-expiry messaging service.

Dispatches idempotent, localized (13 languages + RTL) dual-channel alerts
(Resend email + Web Push / in-app notification) ahead of trial, monthly,
and yearly plan expiration, plus a post-demotion summary when an expired
trial automatically reverts to the Free plan.
"""
from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from app.db.database import get_db
from app.services.credit_manager import FREE_CLOSET_LIMIT
from app.services.email_service import _APP_URL, render_subscription_expiry_html
from app.services.notification_provider import (
    resend_email_provider,
    web_push_provider,
)

logger = logging.getLogger(__name__)

# Ordered most-urgent first so only the closest unsent threshold fires if
# intermediate scheduler runs were missed.
_TRIAL_WINDOWS: tuple[tuple[str, int], ...] = (
    ("trial_24h", 24),
    ("trial_3d", 72),
)
_MONTHLY_WINDOWS: tuple[tuple[str, int], ...] = (
    ("monthly_3d", 72),
)
_YEARLY_WINDOWS: tuple[tuple[str, int], ...] = (
    ("yearly_1d", 24),
    ("yearly_7d", 7 * 24),
    ("yearly_30d", 30 * 24),
)

_MAX_LOOKAHEAD_DAYS = 30

_TIER_DISPLAY: dict[str, dict[str, str]] = {
    "manager": {
        "en": "Manager", "he": "מנהל", "ar": "مدير", "es": "Manager", "fr": "Manager",
        "de": "Manager", "it": "Manager", "pt": "Manager", "ru": "Менеджер",
        "ja": "マネージャー", "nl": "Manager", "zh": "管理版", "hi": "मैनेजर",
    },
    "professional": {
        "en": "Professional", "he": "מקצועי", "ar": "احترافي", "es": "Profesional",
        "fr": "Professionnel", "de": "Professionell", "it": "Professionale",
        "pt": "Profissional", "ru": "Профессиональный", "ja": "プロフェッショナル",
        "nl": "Professioneel", "zh": "专业版", "hi": "प्रोफेशनल",
    },
}

_PRE_EXPIRY_COPY: dict[str, dict[str, str]] = {
    "en": {
        "trial_subject": "Your DressApp {tier} trial ends on {date}",
        "sub_subject": "Your DressApp {tier} {cycle} plan expires on {date}",
        "heading": "Your {tier} access ends soon",
        "trial_body": "Hi {name}, your DressApp {tier} trial ends on {date}. Upgrade before it expires to keep unlimited closet capacity, Cloud Gemini speed, and AI credits.",
        "sub_body": "Hi {name}, your DressApp {tier} ({cycle}) subscription expires on {date}. Renew or verify your billing method on Pricing to avoid interruption.",
        "push_title": "DressApp {tier} expires {date}",
        "push_body": "Your {tier} plan expires on {date}.{risk_short} Tap to keep full access.",
        "risk_warn": "Heads up: {at_risk} items exceed the Free limit ({limit}) and will be safely soft-archived until you upgrade.",
        "risk_short": " {at_risk} items above the Free cap would be archived.",
        "cta": "Manage Subscription",
        "cycle_monthly": "monthly",
        "cycle_yearly": "annual",
        "cycle_trial": "trial",
        "demoted_subject": "Your DressApp trial has ended — moved to Free plan",
        "demoted_heading": "Your trial has ended",
        "demoted_body": "Hi {name}, your DressApp {tier} trial ended and your account is now on the Free plan.",
        "demoted_archived": "{archived} closet items above your Free cap were safely soft-archived and will automatically restore if you upgrade.",
    },
    "he": {
        "trial_subject": "תקופת הניסיון שלך ב-DressApp ({tier}) מסתיימת ב-{date}",
        "sub_subject": "המנוי שלך ב-DressApp ({tier}) מסתיים ב-{date}",
        "heading": "תוקף תוכנית {tier} עומד להסתיים",
        "trial_body": "היי {name}, תקופת הניסיון שלך ב-{tier} מסתיימת ב-{date}. שדרג/י לפני הסיום כדי לשמור על ארון ללא הגבלה וקרדיטי AI.",
        "sub_body": "היי {name}, המנוי {cycle} שלך ב-{tier} מסתיים ב-{date}. ניתן לחדש או לעדכן אמצעי תשלום בעמוד התמחור כדי לשמור על רציפות.",
        "push_title": "תוקף {tier} מסתיים ב-{date}",
        "push_body": "תוכנית {tier} תסתיים ב-{date}.{risk_short} לחץ/י לחידוש.",
        "risk_warn": "שימו לב: {at_risk} פריטים חורגים ממגבלת התוכנית החינמית ({limit}) ויועברו לארכיון בצורה בטוחה עד לשדרוג.",
        "risk_short": " {at_risk} פריטים מעל המגבלה החינמית יועברו לארכיון.",
        "cta": "ניהול מנוי",
        "cycle_monthly": "החודשי",
        "cycle_yearly": "השנתי",
        "cycle_trial": "ניסיון",
        "demoted_subject": "תקופת הניסיון הסתיימה — החשבון עבר לתוכנית החינמית",
        "demoted_heading": "תקופת הניסיון הסתיימה",
        "demoted_body": "היי {name}, תקופת הניסיון שלך ב-{tier} הסתיימה והחשבון עבר כעת לתוכנית החינמית.",
        "demoted_archived": "{archived} פריטים מעל מגבלת החינם הועברו לארכיון וישוחזרו אוטומטית בעת שדרוג.",
    },
    "ar": {
        "trial_subject": "تنتهي الفترة التجريبية لخطة {tier} في DressApp يوم {date}",
        "sub_subject": "ينتهي اشتراك {tier} ({cycle}) في DressApp يوم {date}",
        "heading": "اشتراك {tier} على وشك الانتهاء",
        "trial_body": "مرحبًا {name}، تنتهي فترتك التجريبية في {tier} يوم {date}. قم بالترقية للحفاظ على خزانة غير محدودة ورصيد الذكاء الاصطناعي.",
        "sub_body": "مرحبًا {name}، ينتهي اشتراكك ({cycle}) في {tier} يوم {date}. جدد خطتك من صفحة الأسعار لتجنب الانقطاع.",
        "push_title": "تنتهي خطة {tier} في {date}",
        "push_body": "تنتهي خطتك {tier} في {date}.{risk_short} اضغط للتجديد.",
        "risk_warn": "ملاحظة: يتجاوز {at_risk} عنصرًا الحد المجاني ({limit}) وسيتم أرشفتها بأمان حتى الترقية.",
        "risk_short": " سيتم أرشفة {at_risk} عنصرًا فوق الحد المجاني.",
        "cta": "إدارة الاشتراك",
        "cycle_monthly": "الشهري",
        "cycle_yearly": "السنوي",
        "cycle_trial": "التجريبي",
        "demoted_subject": "انتهت فترتك التجريبية في DressApp — تم التحويل للخطة المجانية",
        "demoted_heading": "انتهت الفترة التجريبية",
        "demoted_body": "مرحبًا {name}، انتهت فترتك التجريبية في {tier} وأصبح حسابك الآن على الخطة المجانية.",
        "demoted_archived": "تمت أرشفة {archived} عنصرًا فوق الحد المجاني بأمان وستتم استعادتها تلقائيًا عند الترقية.",
    },
    "es": {
        "trial_subject": "Tu prueba de DressApp {tier} termina el {date}",
        "sub_subject": "Tu plan {cycle} de DressApp {tier} vence el {date}",
        "heading": "Tu acceso a {tier} termina pronto",
        "trial_body": "Hola {name}, tu prueba de {tier} termina el {date}. Actualiza antes para mantener armario ilimitado y créditos de IA.",
        "sub_body": "Hola {name}, tu suscripción {cycle} de {tier} vence el {date}. Renueva en Precios para continuar sin interrupciones.",
        "push_title": "DressApp {tier} vence el {date}",
        "push_body": "Tu plan {tier} vence el {date}.{risk_short} Toca para gestionar.",
        "risk_warn": "Aviso: {at_risk} prendas superan el límite gratuito ({limit}) y se archivarán de forma segura hasta que actualices.",
        "risk_short": " Se archivarán {at_risk} prendas sobre el límite gratuito.",
        "cta": "Gestionar suscripción",
        "cycle_monthly": "mensual",
        "cycle_yearly": "anual",
        "cycle_trial": "de prueba",
        "demoted_subject": "Tu prueba de DressApp terminó — cuenta en plan Gratis",
        "demoted_heading": "Tu prueba ha terminado",
        "demoted_body": "Hola {name}, tu prueba de {tier} finalizó y tu cuenta pasó al plan Gratis.",
        "demoted_archived": "{archived} prendas que superaban el límite gratuito se archivaron de forma segura y volverán al actualizar.",
    },
    "fr": {
        "trial_subject": "Votre essai DressApp {tier} se termine le {date}",
        "sub_subject": "Votre abonnement {cycle} DressApp {tier} expire le {date}",
        "heading": "Votre accès {tier} arrive à échéance",
        "trial_body": "Bonjour {name}, votre essai {tier} se termine le {date}. Passez à une offre payante pour garder votre dressing illimité et vos crédits IA.",
        "sub_body": "Bonjour {name}, votre abonnement {cycle} {tier} expire le {date}. Renouvelez sur la page Tarifs pour éviter toute interruption.",
        "push_title": "DressApp {tier} expire le {date}",
        "push_body": "Votre offre {tier} expire le {date}.{risk_short} Appuyez pour gérer.",
        "risk_warn": "Attention : {at_risk} articles dépassent la limite gratuite ({limit}) et seront archivés sans perte jusqu'à votre mise à niveau.",
        "risk_short": " {at_risk} articles au-dessus du quota gratuit seront archivés.",
        "cta": "Gérer l'abonnement",
        "cycle_monthly": "mensuel",
        "cycle_yearly": "annuel",
        "cycle_trial": "essai",
        "demoted_subject": "Votre essai DressApp est terminé — passage au plan Gratuit",
        "demoted_heading": "Votre essai est terminé",
        "demoted_body": "Bonjour {name}, votre essai {tier} est terminé et votre compte est passé au plan Gratuit.",
        "demoted_archived": "{archived} articles au-delà de la limite gratuite ont été archivés en toute sécurité.",
    },
    "de": {
        "trial_subject": "Deine DressApp {tier}-Testphase endet am {date}",
        "sub_subject": "Dein DressApp {tier}-Abo ({cycle}) läuft am {date} ab",
        "heading": "Dein {tier}-Zugang endet bald",
        "trial_body": "Hallo {name}, deine {tier}-Testphase endet am {date}. Upgrade rechtzeitig, um unbegrenzte Garderoben-Kapazität und KI-Credits zu behalten.",
        "sub_body": "Hallo {name}, dein {cycle} {tier}-Abo endet am {date}. Verlängere auf der Preisseite, um Unterbrechungen zu vermeiden.",
        "push_title": "DressApp {tier} läuft am {date} ab",
        "push_body": "Dein {tier}-Tarif läuft am {date} ab.{risk_short} Tippen zum Verwalten.",
        "risk_warn": "Hinweis: {at_risk} Artikel überschreiten das Free-Limit ({limit}) und werden sicher archiviert, bis du wieder upgradest.",
        "risk_short": " {at_risk} Artikel über dem Free-Limit werden archiviert.",
        "cta": "Abo verwalten",
        "cycle_monthly": "Monatsabo",
        "cycle_yearly": "Jahresabo",
        "cycle_trial": "Testphase",
        "demoted_subject": "Deine DressApp-Testphase ist beendet — Wechsel zu Free",
        "demoted_heading": "Testphase beendet",
        "demoted_body": "Hallo {name}, deine {tier}-Testphase ist abgelaufen und dein Konto nutzt jetzt den Free-Tarif.",
        "demoted_archived": "{archived} Artikel über dem Free-Limit wurden sicher archiviert und werden beim Upgrade wiederhergestellt.",
    },
    "it": {
        "trial_subject": "La tua prova DressApp {tier} termina il {date}",
        "sub_subject": "Il tuo piano {cycle} DressApp {tier} scade il {date}",
        "heading": "Il tuo accesso {tier} sta per scadere",
        "trial_body": "Ciao {name}, la tua prova {tier} termina il {date}. Passa a un piano superiore per mantenere guardaroba illimitato e crediti IA.",
        "sub_body": "Ciao {name}, il tuo abbonamento {cycle} {tier} scade il {date}. Rinnova nella pagina Prezzi per evitare interruzioni.",
        "push_title": "DressApp {tier} scade il {date}",
        "push_body": "Il tuo piano {tier} scade il {date}.{risk_short} Tocca per gestire.",
        "risk_warn": "Nota: {at_risk} capi superano il limite gratuito ({limit}) e verranno archiviati in sicurezza fino al prossimo upgrade.",
        "risk_short": " {at_risk} capi oltre il limite gratuito verranno archiviati.",
        "cta": "Gestisci abbonamento",
        "cycle_monthly": "mensile",
        "cycle_yearly": "annuale",
        "cycle_trial": "prova",
        "demoted_subject": "La prova DressApp è terminata — passaggio al piano Free",
        "demoted_heading": "Periodo di prova terminato",
        "demoted_body": "Ciao {name}, la tua prova {tier} è terminata e il tuo account è passato al piano Free.",
        "demoted_archived": "{archived} capi oltre il limite gratuito sono stati archiviati in sicurezza e verranno ripristinati con l'upgrade.",
    },
    "pt": {
        "trial_subject": "Seu teste DressApp {tier} termina em {date}",
        "sub_subject": "Seu plano {cycle} DressApp {tier} expira em {date}",
        "heading": "Seu acesso {tier} termina em breve",
        "trial_body": "Olá {name}, seu teste {tier} termina em {date}. Faça upgrade para manter guarda-roupa ilimitado e créditos de IA.",
        "sub_body": "Olá {name}, sua assinatura {cycle} {tier} expira em {date}. Renove na página de Preços para evitar interrupções.",
        "push_title": "DressApp {tier} expira em {date}",
        "push_body": "Seu plano {tier} expira em {date}.{risk_short} Toque para gerenciar.",
        "risk_warn": "Atenção: {at_risk} peças excedem o limite gratuito ({limit}) e serão arquivadas com segurança até você fazer upgrade.",
        "risk_short": " {at_risk} peças acima do limite gratuito serão arquivadas.",
        "cta": "Gerenciar assinatura",
        "cycle_monthly": "mensal",
        "cycle_yearly": "anual",
        "cycle_trial": "teste",
        "demoted_subject": "Seu teste DressApp terminou — alterado para plano Gratuito",
        "demoted_heading": "Seu teste terminou",
        "demoted_body": "Olá {name}, seu teste {tier} terminou e sua conta agora está no plano Gratuito.",
        "demoted_archived": "{archived} peças acima do limite gratuito foram arquivadas com segurança e voltam automaticamente no upgrade.",
    },
    "ru": {
        "trial_subject": "Пробный период DressApp {tier} заканчивается {date}",
        "sub_subject": "Подписка DressApp {tier} ({cycle}) истекает {date}",
        "heading": "Срок действия {tier} скоро истекает",
        "trial_body": "Здравствуйте, {name}! Ваш пробный период {tier} заканчивается {date}. Оформите подписку, чтобы сохранить безлимитный гардероб и ИИ-кредиты.",
        "sub_body": "Здравствуйте, {name}! Ваша подписка ({cycle}) {tier} истекает {date}. Продлите план на странице тарифов.",
        "push_title": "DressApp {tier} истекает {date}",
        "push_body": "План {tier} истекает {date}.{risk_short} Нажмите для управления.",
        "risk_warn": "Обратите внимание: {at_risk} вещей превышают бесплатный лимит ({limit}) и будут безопасно скрыты в архив до обновления плана.",
        "risk_short": " {at_risk} вещей сверх лимита будут архивированы.",
        "cta": "Управлять подпиской",
        "cycle_monthly": "месячная",
        "cycle_yearly": "годовая",
        "cycle_trial": "пробная",
        "demoted_subject": "Пробный период DressApp завершён — включён бесплатный план",
        "demoted_heading": "Пробный период завершён",
        "demoted_body": "Здравствуйте, {name}! Пробный период {tier} завершён, аккаунт переведён на бесплатный план.",
        "demoted_archived": "{archived} вещей сверх бесплатного лимита перенесены в архив и восстановятся при обновлении.",
    },
    "ja": {
        "trial_subject": "DressApp {tier} トライアルは {date} に終了します",
        "sub_subject": "DressApp {tier} ({cycle}) プランは {date} に期限を迎えます",
        "heading": "{tier} の有効期限が近づいています",
        "trial_body": "{name} さん、{tier} トライアルは {date} に終了します。無制限のクローゼット容量とAIクレジットを継続するにはアップグレードしてください。",
        "sub_body": "{name} さん、{tier}（{cycle}）サブスクリプションは {date} に終了します。料金ページから更新してください。",
        "push_title": "DressApp {tier} 期限: {date}",
        "push_body": "{tier} プランは {date} に終了します。{risk_short} タップして管理。",
        "risk_warn": "ご注意: 無料枠 ({limit}点) を超える {at_risk} 点のアイテムはアップグレードまで安全にアーカイブされます。",
        "risk_short": " 無料枠超過分 {at_risk} 点がアーカイブ対象です。",
        "cta": "プランを管理",
        "cycle_monthly": "月額",
        "cycle_yearly": "年額",
        "cycle_trial": "トライアル",
        "demoted_subject": "DressApp トライアル終了 — 無料プランへ移行しました",
        "demoted_heading": "トライアルが終了しました",
        "demoted_body": "{name} さん、{tier} トライアルが終了し無料プランに移行しました。",
        "demoted_archived": "無料上限を超える {archived} 点は安全にアーカイブされ、アップグレード時に自動復元されます。",
    },
    "nl": {
        "trial_subject": "Je DressApp {tier}-proefperiode eindigt op {date}",
        "sub_subject": "Je {cycle} DressApp {tier}-abonnement verloopt op {date}",
        "heading": "Je toegang tot {tier} verloopt binnenkort",
        "trial_body": "Hoi {name}, je {tier}-proefperiode eindigt op {date}. Upgrade op tijd om onbeperkte kastruimte en AI-credits te behouden.",
        "sub_body": "Hoi {name}, je {cycle} {tier}-abonnement verloopt op {date}. Verleng via de prijspagina om onderbreking te voorkomen.",
        "push_title": "DressApp {tier} verloopt op {date}",
        "push_body": "Je {tier}-plan verloopt op {date}.{risk_short} Tik om te beheren.",
        "risk_warn": "Let op: {at_risk} items overschrijden de gratis limiet ({limit}) en worden veilig gearchiveerd tot je upgradet.",
        "risk_short": " {at_risk} items boven de gratis limiet worden gearchiveerd.",
        "cta": "Abonnement beheren",
        "cycle_monthly": "maandelijks",
        "cycle_yearly": "jaarlijks",
        "cycle_trial": "proef",
        "demoted_subject": "Je DressApp-proefperiode is afgelopen — overgezet naar Gratis",
        "demoted_heading": "Proefperiode afgelopen",
        "demoted_body": "Hoi {name}, je {tier}-proefperiode is geëindigd en je account staat nu op het Gratis plan.",
        "demoted_archived": "{archived} items boven de gratis limiet zijn veilig gearchiveerd en worden bij een upgrade hersteld.",
    },
    "zh": {
        "trial_subject": "您的 DressApp {tier} 试用将于 {date} 到期",
        "sub_subject": "您的 DressApp {tier}（{cycle}）订阅将于 {date} 到期",
        "heading": "您的 {tier} 权益即将到期",
        "trial_body": "{name} 您好，您的 {tier} 试用将于 {date} 结束。请提前升级以保留无限衣橱容量与 AI 额度。",
        "sub_body": "{name} 您好，您的 {tier}（{cycle}）订阅将于 {date} 到期。请前往定价页面续费以免中断。",
        "push_title": "DressApp {tier} 将于 {date} 到期",
        "push_body": "您的 {tier} 方案将于 {date} 到期。{risk_short} 点击管理订阅。",
        "risk_warn": "提示：超过免费上限（{limit} 件）的 {at_risk} 件衣物将被安全归档，升级后自动恢复。",
        "risk_short": " 超出免费限额的 {at_risk} 件衣物将被归档。",
        "cta": "管理订阅",
        "cycle_monthly": "按月",
        "cycle_yearly": "按年",
        "cycle_trial": "试用",
        "demoted_subject": "您的 DressApp 试用已结束 — 已切换至免费版",
        "demoted_heading": "试用已结束",
        "demoted_body": "{name} 您好，您的 {tier} 试用已结束，账户已切换为免费版。",
        "demoted_archived": "超出免费限额的 {archived} 件衣物已安全归档，升级后将自动恢复。",
    },
    "hi": {
        "trial_subject": "आपका DressApp {tier} ट्रायल {date} को समाप्त हो रहा है",
        "sub_subject": "आपका DressApp {tier} ({cycle}) प्लान {date} को समाप्त हो रहा है",
        "heading": "आपका {tier} एक्सेस जल्द समाप्त होगा",
        "trial_body": "नमस्ते {name}, आपका {tier} ट्रायल {date} को समाप्त होगा। अनलिमिटेड क्लोसेट और AI क्रेडिट्स जारी रखने के लिए अपग्रेड करें।",
        "sub_body": "नमस्ते {name}, आपका {cycle} {tier} सब्सक्रिप्शन {date} को समाप्त हो रहा है। बिना रुकावट जारी रखने के लिए प्राइसिंग पेज पर नवीनीकरण करें।",
        "push_title": "DressApp {tier} की समाप्ति {date}",
        "push_body": "आपका {tier} प्लान {date} को समाप्त होगा।{risk_short} प्रबंधित करने के लिए टैप करें।",
        "risk_warn": "ध्यान दें: {at_risk} आइटम फ्री सीमा ({limit}) से अधिक हैं और अपग्रेड करने तक सुरक्षित रूप से आर्काइव रहेंगे।",
        "risk_short": " फ्री सीमा से ऊपर {at_risk} आइटम आर्काइव होंगे।",
        "cta": "सब्सक्रिप्शन प्रबंधित करें",
        "cycle_monthly": "मासिक",
        "cycle_yearly": "वार्षिक",
        "cycle_trial": "ट्रायल",
        "demoted_subject": "आपका DressApp ट्रायल समाप्त हो गया — फ्री प्लान सक्रिय",
        "demoted_heading": "ट्रायल समाप्त हुआ",
        "demoted_body": "नमस्ते {name}, आपका {tier} ट्रायल समाप्त हो गया है और आपका खाता अब फ्री प्लान पर है।",
        "demoted_archived": "फ्री सीमा से ऊपर के {archived} आइटम सुरक्षित आर्काइव किए गए हैं और अपग्रेड पर स्वतः वापस आ जाएंगे।",
    },
}


def _short_lang(user: dict[str, Any]) -> str:
    raw = (user.get("preferred_language") or user.get("locale") or "en").lower().split("-")[0]
    return raw if raw in _PRE_EXPIRY_COPY else "en"


def _parse_iso_dt(raw: Any) -> datetime | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    try:
        dt = datetime.fromisoformat(raw.strip().replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def _resolve_plan_kind(user: dict[str, Any]) -> tuple[str, bool]:
    """Return ``(normalized_tier, is_trial)`` for an active expiring plan."""
    sub = user.get("subscription") or {}
    trial_info = user.get("trial_info") or {}
    raw_tier = (sub.get("tier") or sub.get("plan_type") or "manager").lower()
    if raw_tier in ("pro", "manager"):
        tier = "manager"
    elif raw_tier in ("business", "professional"):
        tier = "professional"
    else:
        tier = raw_tier

    plan_type = (sub.get("plan_type") or "").lower()
    sub_exp = sub.get("expires_at")
    trial_exp = trial_info.get("expires_at")
    is_trial = bool(
        plan_type in ("pro", "business")
        or (
            trial_info
            and not trial_info.get("expired")
            and trial_exp
            and trial_exp == sub_exp
        )
    )
    return tier, is_trial


def detect_expiry_window(
    user: dict[str, Any],
    *,
    now: datetime | None = None,
) -> tuple[str, datetime, str, bool] | None:
    """Return ``(window_key, expires_at_dt, expires_at_iso, is_trial)`` if a reminder is due."""
    sub = user.get("subscription") or {}
    if not sub.get("is_active"):
        return None
    plan_type = (sub.get("plan_type") or "").lower()
    tier, is_trial = _resolve_plan_kind(user)
    if tier == "free" or plan_type == "free":
        return None

    expires_raw = sub.get("expires_at")
    expires_dt = _parse_iso_dt(expires_raw)
    if not expires_dt:
        return None

    now_utc = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    remaining_hours = (expires_dt - now_utc).total_seconds() / 3600.0
    if remaining_hours <= 0:
        return None

    if is_trial:
        windows = _TRIAL_WINDOWS
    elif plan_type == "yearly":
        windows = _YEARLY_WINDOWS
    else:
        windows = _MONTHLY_WINDOWS

    sent_map = user.get("subscription_alerts_sent") or {}
    expires_iso = str(expires_raw)
    for window_key, max_hours in windows:
        if remaining_hours <= max_hours:
            if sent_map.get(window_key) == expires_iso:
                return None  # Most urgent window was already dispatched for this cycle
            return window_key, expires_dt, expires_iso, is_trial
    return None


async def compute_demotion_impact(db: Any, user: dict[str, Any]) -> dict[str, int]:
    """Compute how many active closet items would exceed the Free tier ceiling."""
    bonus = int(user.get("closet_capacity_bonus") or 0)
    effective_limit = min(150, FREE_CLOSET_LIMIT + bonus)
    active_count = await db.closet_items.count_documents(
        {
            "user_id": user["id"],
            "archived": {"$ne": True},
            "is_starter_capsule": {"$ne": True},
            "tags": {"$nin": ["starter_capsule"]},
        }
    )
    return {
        "active_count": int(active_count),
        "free_limit": effective_limit,
        "at_risk_items": max(0, int(active_count) - effective_limit),
    }


def build_localized_expiry_message(
    lang: str,
    *,
    window_key: str,
    tier: str,
    expires_at_dt: datetime,
    at_risk_items: int,
    free_limit: int,
    is_trial: bool,
    plan_type: str,
    display_name: str,
) -> dict[str, Any]:
    """Render localized pre-expiry email & push copy across all 13 supported locales."""
    short = lang if lang in _PRE_EXPIRY_COPY else "en"
    t = _PRE_EXPIRY_COPY[short]
    tier_label = (_TIER_DISPLAY.get(tier) or {}).get(short) or tier.title()
    date_str = expires_at_dt.strftime("%Y-%m-%d")
    cycle_key = "cycle_trial" if is_trial else ("cycle_yearly" if plan_type == "yearly" else "cycle_monthly")
    cycle_label = t[cycle_key]
    name = display_name or "there"

    subject_tpl = t["trial_subject"] if is_trial else t["sub_subject"]
    body_tpl = t["trial_body"] if is_trial else t["sub_body"]
    risk_warn = (
        t["risk_warn"].format(at_risk=at_risk_items, limit=free_limit)
        if at_risk_items > 0
        else None
    )
    risk_short = (
        t["risk_short"].format(at_risk=at_risk_items)
        if at_risk_items > 0
        else ""
    )

    return {
        "lang": short,
        "is_rtl": short in ("he", "ar"),
        "subject": subject_tpl.format(tier=tier_label, cycle=cycle_label, date=date_str),
        "heading": t["heading"].format(tier=tier_label, date=date_str),
        "body": body_tpl.format(name=name, tier=tier_label, cycle=cycle_label, date=date_str),
        "warning": risk_warn,
        "push_title": t["push_title"].format(tier=tier_label, date=date_str),
        "push_body": t["push_body"].format(tier=tier_label, date=date_str, risk_short=risk_short),
        "cta_label": t["cta"],
        "cta_href": f"{_APP_URL}/pricing",
    }


def _reminders_opted_out(user: dict[str, Any]) -> bool:
    prefs = user.get("notification_preferences") or {}
    if prefs.get("subscription_reminders") is False:
        return True
    if prefs.get("billing_reminders") is False:
        return True
    return False


async def send_subscription_expiry_notice(
    db: Any,
    user: dict[str, Any],
    *,
    now: datetime | None = None,
    email_provider: Any = resend_email_provider,
    push_provider: Any = web_push_provider,
) -> dict[str, Any]:
    """Check a user's subscription window and dispatch an idempotent dual-channel alert."""
    if _reminders_opted_out(user):
        return {"status": "skipped", "reason": "opted_out"}

    detected = detect_expiry_window(user, now=now)
    if not detected:
        return {"status": "skipped", "reason": "no_window_due"}

    window_key, expires_dt, expires_iso, is_trial = detected
    user_id = user["id"]

    # Atomically claim this (user_id, window_key, expires_at) reminder before dispatching.
    claim_res = await db.users.update_one(
        {
            "id": user_id,
            f"subscription_alerts_sent.{window_key}": {"$ne": expires_iso},
        },
        {
            "$set": {
                f"subscription_alerts_sent.{window_key}": expires_iso,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }
        },
    )
    if getattr(claim_res, "modified_count", 1) == 0:
        return {"status": "skipped", "reason": "already_sent"}

    impact = await compute_demotion_impact(db, user)
    tier, _ = _resolve_plan_kind(user)
    plan_type = ((user.get("subscription") or {}).get("plan_type") or "monthly").lower()
    lang = _short_lang(user)
    display_name = user.get("display_name") or user.get("first_name") or (user.get("email") or "").split("@")[0]

    msg = build_localized_expiry_message(
        lang,
        window_key=window_key,
        tier=tier,
        expires_at_dt=expires_dt,
        at_risk_items=impact["at_risk_items"],
        free_limit=impact["free_limit"],
        is_trial=is_trial,
        plan_type=plan_type,
        display_name=display_name,
    )

    email_sent = False
    push_sent = False
    recipient_email = user.get("email")

    if recipient_email:
        html = render_subscription_expiry_html(
            heading=msg["heading"],
            body_text=msg["body"],
            warning_text=msg["warning"],
            cta_label=msg["cta_label"],
            cta_href=msg["cta_href"],
            lang=msg["lang"],
            preheader=msg["subject"],
        )
        try:
            res = await email_provider.send_email(recipient_email, msg["subject"], html)
            email_sent = isinstance(res, dict) and not res.get("error")
        except Exception as exc:  # noqa: BLE001
            logger.warning("Pre-expiry email failed for user %s: %s", user_id, exc)

    try:
        await push_provider.send_push(
            user_id,
            msg["push_title"],
            msg["push_body"],
            {
                "type": "subscription_expiry",
                "window": window_key,
                "expires_at": expires_iso,
                "url": "/pricing",
                "at_risk_items": impact["at_risk_items"],
            },
        )
        push_sent = True
    except Exception as exc:  # noqa: BLE001
        logger.warning("Pre-expiry push failed for user %s: %s", user_id, exc)

    if not email_sent and not push_sent:
        await db.users.update_one(
            {"id": user_id},
            {"$unset": {f"subscription_alerts_sent.{window_key}": ""}},
        )
        return {"status": "failed", "window": window_key}

    dedup_key = f"{user_id}:{expires_iso}:{window_key}"
    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        await db.subscription_notifications.insert_one(
            {
                "id": str(uuid.uuid4()),
                "dedup_key": dedup_key,
                "user_id": user_id,
                "window": window_key,
                "expires_at": expires_iso,
                "is_trial": is_trial,
                "tier": tier,
                "at_risk_items": impact["at_risk_items"],
                "email_sent": email_sent,
                "push_sent": push_sent,
                "created_at": now_iso,
            }
        )
    except Exception as exc:  # noqa: BLE001
        logger.debug("subscription_notifications ledger insert skipped: %s", exc)

    return {
        "status": "sent",
        "window": window_key,
        "email_sent": email_sent,
        "push_sent": push_sent,
        "at_risk_items": impact["at_risk_items"],
    }


async def notify_plan_demoted(
    db: Any,
    user: dict[str, Any],
    *,
    archived_count: int = 0,
    prior_tier: str = "manager",
    email_provider: Any = resend_email_provider,
    push_provider: Any = web_push_provider,
) -> dict[str, Any]:
    """Send an immediate notification when an expired trial is demoted to the Free plan."""
    user_id = user["id"]
    lang = _short_lang(user)
    t = _PRE_EXPIRY_COPY[lang]
    tier_label = (_TIER_DISPLAY.get(prior_tier) or {}).get(lang) or prior_tier.title()
    name = user.get("display_name") or user.get("first_name") or (user.get("email") or "").split("@")[0] or "there"
    subject = t["demoted_subject"].format(tier=tier_label)
    heading = t["demoted_heading"]
    body_text = t["demoted_body"].format(name=name, tier=tier_label)
    warn_text = t["demoted_archived"].format(archived=archived_count) if archived_count > 0 else None

    email_sent = False
    if user.get("email"):
        html = render_subscription_expiry_html(
            heading=heading,
            body_text=body_text,
            warning_text=warn_text,
            cta_label=t["cta"],
            cta_href=f"{_APP_URL}/pricing",
            lang=lang,
            preheader=subject,
        )
        try:
            res = await email_provider.send_email(user["email"], subject, html)
            email_sent = isinstance(res, dict) and not res.get("error")
        except Exception as exc:  # noqa: BLE001
            logger.warning("Plan demotion email failed for user %s: %s", user_id, exc)

    push_sent = False
    try:
        push_body = warn_text or body_text
        await push_provider.send_push(
            user_id,
            heading,
            push_body,
            {"type": "plan_demoted", "archived_count": archived_count, "url": "/pricing"},
        )
        push_sent = True
    except Exception as exc:  # noqa: BLE001
        logger.warning("Plan demotion push failed for user %s: %s", user_id, exc)

    return {"email_sent": email_sent, "push_sent": push_sent}


async def run_subscription_expiry_notifications(*, now: datetime | None = None) -> dict[str, int]:
    """Daily batch job scanning active subscriptions/trials for upcoming expiry notices."""
    db = get_db()
    now_utc = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    horizon_iso = (now_utc + timedelta(days=_MAX_LOOKAHEAD_DAYS)).isoformat()

    cursor = db.users.find(
        {
            "subscription.is_active": True,
            "subscription.expires_at": {"$gt": now_utc.isoformat(), "$lte": horizon_iso},
        }
    )

    stats = {"scanned": 0, "notified": 0, "skipped": 0, "failed": 0}
    async for user in cursor:
        stats["scanned"] += 1
        try:
            res = await send_subscription_expiry_notice(db, user, now=now_utc)
            if res.get("status") == "sent":
                stats["notified"] += 1
            elif res.get("status") == "failed":
                stats["failed"] += 1
            else:
                stats["skipped"] += 1
        except Exception as exc:  # noqa: BLE001
            stats["failed"] += 1
            logger.error("Error notifying user %s of subscription expiry: %s", user.get("id"), exc)

    logger.info("Subscription pre-expiry notifications completed: %s", stats)
    return stats
