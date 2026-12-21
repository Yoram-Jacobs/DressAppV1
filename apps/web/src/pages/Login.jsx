import { Link, useLocation } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { useTranslation } from "react-i18next";
import { GoogleAuthButton } from "@/components/GoogleAuthButton";
import { BrandLogo } from "@/components/BrandLogo";
import { LanguagePicker } from "@/components/LanguagePicker";
import loginimg from "../assets/img/loginimg.webp";

export default function Login() {
  const { t } = useTranslation();
  const location = useLocation();
  const fromObj = location.state?.from;
  const nextPath =
    typeof fromObj === "string"
      ? fromObj
      : fromObj?.pathname
        ? `${fromObj.pathname}${fromObj.search || ""}`
        : "/home";

  return (
    <div className="relative grid min-h-[100dvh] grid-rows-[auto_1fr] overflow-x-hidden bg-accent-beige md:grid-rows-none md:grid-cols-[3fr_2fr]">
      <Helmet>
        <title>{t("auth.metaTitle", { defaultValue: "Sign In — DressApp" })}</title>
        <meta name="robots" content="noindex, follow" />
      </Helmet>
      {/* Floating language "bulb" — top-end so guests can flip language
          before signing in. Stays above image + form on every breakpoint. */}
      <div className="absolute top-[max(0.75rem,env(safe-area-inset-top))] end-3 z-30 sm:end-4">
        <LanguagePicker
          className="rounded-full bg-card/80 backdrop-blur-sm border-border shadow-sm hover:bg-card"
          testIdSuffix="login"
        />
      </div>

      {/* Editorial image — compact hero on mobile, full-height column on md+ */}
      <div className="relative order-1 h-[38vh] max-h-[280px] min-h-[176px] md:h-full md:max-h-none md:min-h-0">
        <figure className="relative h-full w-full overflow-hidden">
          <img
            src={loginimg}
            alt={t("pages.login.editorial_street_style")}
            className="absolute inset-0 h-full w-full object-cover object-[center_28%] md:object-center"
          />
        </figure>
      </div>

      <div className="order-2 flex flex-col justify-center px-5 py-6 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] sm:px-8 sm:py-8 md:p-10">
        <div className="mx-auto w-full max-w-md min-w-0 md:mx-0">
          {/* Tagline & Editorial header without background */}
          <div className="mb-6 sm:mb-8">
            <h6 className="mb-1 text-[15px] font-bold text-primary-brand sm:text-[17px]">
              {t("auth.tagline")}
            </h6>
            <p className="text-[12px] font-semibold italic leading-snug text-text-brand sm:text-[14px]">
              {t("auth.editorial")}
            </p>
          </div>

          <div className="mb-4 sm:mb-5">
            <BrandLogo size="lg" testId="brand-logo" className="max-[380px]:[&_span]:text-2xl" />
          </div>
          <h1 className="mb-1 text-[16px] font-extrabold text-dark-brand sm:text-2xl">
            {t("auth.welcomeBack")}
          </h1>
          <p className="mb-5 text-[14px] font-bold text-text-brand">
            {t("auth.signInSub")}
          </p>

          <div className="mb-4 space-y-3 sm:mb-6" data-testid="google-signin-block">
            <GoogleAuthButton
              next={nextPath}
              label={t("auth.continueWithGoogle")}
              testId="login-google-button"
              className="w-full min-h-11"
            />
            <p className="text-center text-[11px] leading-relaxed text-text-brand/80">
              {t("auth.legalNoticePrefix", {
                defaultValue: "By continuing, you agree to our",
              })}{" "}
              <Link
                to="/terms"
                className="text-primary-brand underline underline-offset-2 hover:opacity-80"
                data-testid="login-terms-link"
              >
                {t("footer.termsOfUse", { defaultValue: "Terms of Service" })}
              </Link>{" "}
              {t("common.and", { defaultValue: "and" })}{" "}
              <Link
                to="/privacy"
                className="text-primary-brand underline underline-offset-2 hover:opacity-80"
                data-testid="login-privacy-link"
              >
                {t("footer.privacyPolicy", { defaultValue: "Privacy Policy" })}
              </Link>
              .
            </p>
          </div>

          <p className="mt-4 text-xs font-semibold text-text-brand">
            {t("onboarding.newToDressApp", { defaultValue: "New to DressApp?" })}{" "}
            <Link
              to="/onboarding"
              className="text-primary-brand underline underline-offset-4 hover:opacity-80"
              data-testid="login-start-onboarding-link"
            >
              {t("onboarding.startSetupLink", {
                defaultValue: "Personalize your AI Stylist & 3D Avatar in 60s",
              })}
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
