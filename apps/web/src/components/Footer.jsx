import { useEffect, useState, lazy, Suspense } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";

const HelpMenu = lazy(() => import("@/components/HelpMenu"));

const SOCIAL_ITEMS = [
  { key: "instagram", label: "Instagram", icon: "bi-instagram" },
  { key: "tiktok", label: "TikTok", icon: "bi-tiktok" },
  { key: "youtube", label: "YouTube", icon: "bi-youtube" },
  { key: "facebook", label: "Facebook", icon: "bi-facebook" },
];

export const Footer = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const getFeatureLink = (path) => (user ? path : "/onboarding");
  const currentYear = new Date().getFullYear();
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpTab, setHelpTab] = useState("best-practice");
  const [socialLinks, setSocialLinks] = useState({
    instagram: null,
    tiktok: null,
    youtube: null,
    facebook: null,
  });

  useEffect(() => {
    let active = true;
    api.misc
      ?.getSocialLinks?.()
      .then((data) => {
        if (active && data && typeof data === "object") {
          setSocialLinks({
            instagram: data.instagram || null,
            tiktok: data.tiktok || null,
            youtube: data.youtube || null,
            facebook: data.facebook || null,
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return (
    <footer className="bg-black text-white">
      <div className="w-full px-[40px] pt-[80px] pb-[20px] max-[480px]:px-[15px] max-[480px]:pt-[30px] max-[480px]:pb-[80px]">
        {/* Footer Main */}
        <div className="grid grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-12 lg:gap-8 items-center">
          {/* Brand / Description */}
          <div className="lg:col-span-3">
            <div className="flex flex-col">
              <Link
                to="/"
                className="inline-block w-fit text-2xl font-extrabold tracking-tight text-white no-underline transition-opacity duration-200 hover:opacity-80"
              >
                Dress<span className="text-primary-brand ms-2">App</span>
              </Link>

              <p className="mt-5 max-w-sm text-sm leading-7 text-white/60">
                {t("footer.description", {
                  defaultValue:
                    "The next-generation autonomous wardrobe catalog system utilizing predictive AI algorithms for optimal styling and high-end carbon consciousness.",
                })}
              </p>

              {/* Social Links (drawn from backend /api/v1/social-links) */}
              <div className="mt-6 flex items-center gap-3">
                {SOCIAL_ITEMS.map(({ key, label, icon }) => {
                  const url = socialLinks[key];
                  if (url && /^https?:\/\//i.test(url)) {
                    return (
                      <a
                        key={key}
                        href={url}
                        className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 text-white/70 no-underline transition-smooth hover:-translate-y-[3px] hover:bg-primary-brand"
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={label}
                      >
                        <i className={`bi ${icon} text-base`} />
                      </a>
                    );
                  }
                  return (
                    <span
                      key={key}
                      className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 text-white/30 cursor-default"
                      aria-label={label}
                      aria-disabled="true"
                      title={t("common.comingSoon", { defaultValue: "Coming soon" })}
                    >
                      <i className={`bi ${icon} text-base`} />
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
          {/* Company */}
          <div className="lg:col-span-2">
            <h5 className="mb-5 text-sm text-white font-bold">
              {t("footer.company", {
                defaultValue: "Company",
              })}
            </h5>

            <ul className="m-0 list-none space-y-3 p-0">
              <li>
                <Link
                  to="/about"
                  onClick={() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' })}
                  className="text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("footer.aboutUs", {
                    defaultValue: "About Us",
                  })}
                </Link>
              </li>

              <li>
                <Link
                  to={getFeatureLink("/experts")}
                  className="text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("nav.experts", {
                    defaultValue: "Experts & Stylists",
                  })}
                </Link>
              </li>

              <li>
                <Link
                  to="/pricing"
                  className="text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("nav.pricing", {
                    defaultValue: "Pricing & Plans",
                  })}
                </Link>
              </li>

              <li>
                <Link
                  to={getFeatureLink("/me/stats")}
                  className="text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("footer.sustainabilityReport", {
                    defaultValue: "Wardrobe Insights",
                  })}
                </Link>
              </li>
            </ul>
          </div>
          {/* Features */}
          <div className="lg:col-span-2">
            <h5 className="mb-5 text-sm text-white font-bold">
              {t("footer.features", {
                defaultValue: "Features",
              })}
            </h5>

            <ul className="m-0 list-none space-y-3 p-0">
              <li>
                <Link
                  to={getFeatureLink("/closet")}
                  className="text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("footer.digitalCloset", {
                    defaultValue: "Digital Closet",
                  })}
                </Link>
              </li>

              <li>
                <Link
                  to={getFeatureLink("/stylist")}
                  className="text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("footer.aiStylistChat", {
                    defaultValue: "AI Stylist Chat",
                  })}
                </Link>
              </li>

              <li>
                <Link
                  to={getFeatureLink("/trends")}
                  className="text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("footer.trendScout", {
                    defaultValue: "Trend Scout",
                  })}
                </Link>
              </li>

              <li>
                <Link
                  to={getFeatureLink("/suitcase")}
                  className="text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("footer.travelCapsule", {
                    defaultValue: "Travel Capsule",
                  })}
                </Link>
              </li>
            </ul>
          </div>
          {/* Marketplace */}
          <div className="lg:col-span-2">
            <h5 className="mb-5 text-sm text-white font-bold">
              {t("footer.marketplace", {
                defaultValue: "Marketplace",
              })}
            </h5>

            <ul className="m-0 list-none space-y-3 p-0">
              <li>
                <Link
                  to={getFeatureLink("/market")}
                  className="text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("footer.buySell", {
                    defaultValue: "Buy & Sell",
                  })}
                </Link>
              </li>

              <li>
                <Link
                  to={getFeatureLink("/market")}
                  className="text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("footer.directSwaps", {
                    defaultValue: "Direct Swaps",
                  })}
                </Link>
              </li>

              <li>
                <Link
                  to={getFeatureLink("/campaigns/mine")}
                  className="text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("footer.donationsTracker", {
                    defaultValue: "Campaigns & Offers",
                  })}
                </Link>
              </li>

              <li>
                <Link
                  to={getFeatureLink("/ads")}
                  className="text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("footer.zeroWastePolicy", {
                    defaultValue: "Ad Placement Hub",
                  })}
                </Link>
              </li>
            </ul>
          </div>
          {/* Support */}
          <div className="lg:col-span-3">
            <h5 className="mb-5 text-sm text-white font-bold">
              {t("footer.support", {
                defaultValue: "Support",
              })}
            </h5>

            <ul className="m-0 list-none space-y-3 p-0">
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setHelpTab("best-practice");
                    setHelpOpen(true);
                  }}
                  data-testid="footer-best-practices"
                  className="bg-transparent border-0 p-0 text-start cursor-pointer text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("footer.bestPractices", {
                    defaultValue: "Best Practices",
                  })}
                </button>
              </li>

              <li>
                <button
                  type="button"
                  onClick={() => {
                    setHelpTab("qa");
                    setHelpOpen(true);
                  }}
                  data-testid="footer-qa-faq"
                  className="bg-transparent border-0 p-0 text-start cursor-pointer text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("footer.qaFaq", {
                    defaultValue: "Q&A & FAQ",
                  })}
                </button>
              </li>

              <li>
                <button
                  type="button"
                  onClick={() => navigate("/extension/connect")}
                  className="bg-transparent border-0 p-0 text-start cursor-pointer text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("footer.dppApiSpecs", {
                    defaultValue: "Browser Extension Bridge",
                  })}
                </button>
              </li>

              <li>
                <Link
                  to="/privacy"
                  className="text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("footer.privacyPolicy", {
                    defaultValue: "Privacy Policy",
                  })}
                </Link>
              </li>

              <li>
                <Link
                  to="/terms"
                  className="text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("footer.termsOfUse", {
                    defaultValue: "Terms of Use",
                  })}
                </Link>
              </li>

              <li>
                <a
                  href="mailto:dev@dressapp.co"
                  data-testid="footer-contact-us"
                  className="text-sm text-white/60 no-underline transition-smooth duration-200 hover:text-white"
                >
                  {t("footer.contactUs", {
                    defaultValue: "Contact Us",
                  })}
                </a>
              </li>
            </ul>
          </div>
        </div>
        {/* Footer Bottom */}
        <div className="mt-[80px] flex flex-col gap-4 border-t border-white/10 pt-[20px] md:flex-row md:items-center md:justify-between max-[480px]:mt-[15px] max-[480px]:mb-[15px]">
          <p className="m-0 text-xs leading-6 text-white/50">
            © {currentYear} DressApp Ltd.{" "}
            {t("footer.rights", {
              defaultValue:
                "All rights reserved. Designed to luxurious ecological specifications.",
            })}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/privacy"
              className="text-xs text-white/50 no-underline transition-smooth duration-200 hover:text-white"
            >
              {t("footer.privacyPolicy", {
                defaultValue: "Privacy Policy",
              })}
            </Link>

            <span className="text-xs text-white/30">|</span>

            <Link
              to="/terms"
              className="text-xs text-white/50 no-underline transition-smooth duration-200 hover:text-white"
            >
              {t("footer.termsOfUse", {
                defaultValue: "Terms of Service",
              })}
            </Link>
          </div>
        </div>
      </div>

      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="rounded-[12px] !max-w-6xl max-h-[85vh] overflow-y-auto p-5">
          {helpOpen && (
            <Suspense fallback={<div className="p-8 text-center text-sm text-muted-foreground">Loading...</div>}>
              <HelpMenu initialTab={helpTab} />
            </Suspense>
          )}
        </DialogContent>
      </Dialog>
    </footer>
  );
};