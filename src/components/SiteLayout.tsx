import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, BookOpen, Bug, LogOut, Menu, Radio, Settings, Shield, UserRound, Users, X } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useAppearance, type AppearancePreference } from "../contexts/AppearanceContext";
import { ErrorDialog } from "./ErrorDialog";
import { ProfileAvatar } from "./ProfileAvatar";

const APP_VERSION = "0.4.0";
const BUG_REPORT_FORM_URL = "https://docs.google.com/forms/d/e/1FAIpQLSdfqRUryYxVs2obwgptvPGh4v2HiiaZ_txvO4NGqeD-Zd5W1A/viewform?usp=publish-editor";

export function SiteLayout() {
  const { user, profile, profileLoading, profileError, isPlatformAdmin, signOut } = useAuth();
  const { preference, setPreference } = useAppearance();
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (!accountMenuOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !accountMenuRef.current?.contains(event.target)) {
        setAccountMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setAccountMenuOpen(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [accountMenuOpen]);

  useEffect(() => {
    setMenuOpen(false);
    setAccountMenuOpen(false);
  }, [location.pathname]);

  async function handleSignOut() {
    setSignOutError(null);
    try {
      await signOut();
      setMenuOpen(false);
      setAccountMenuOpen(false);
      navigate("/");
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : "Could not sign out.");
    }
  }

  function closeMenu() {
    setMenuOpen(false);
  }

  function closeAccountMenu() {
    setAccountMenuOpen(false);
  }

  return (
    <>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <header className="site-header">
        <div className="nav-wrap">
          <Link className="brand" to="/" aria-label="Robotics Quizzes home" onClick={closeMenu}>
            <img className="brand-logo" src="/robotics-quizzes-logo.jpg" alt="" />
            <span className="brand-name">Robotics<span>Quizzes</span></span>
          </Link>
          <button
            className="mobile-menu-toggle"
            type="button"
            aria-label={menuOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={menuOpen}
            aria-controls="primary-navigation"
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
          <nav
            id="primary-navigation"
            className={`primary-nav${menuOpen ? " is-open" : ""}`}
            aria-label="Main navigation"
          >
            <NavLink to="/" end onClick={closeMenu}>Home</NavLink>
            <NavLink to="/explore" onClick={closeMenu}>Explore quizzes</NavLink>
            <NavLink to="/leaderboards" onClick={closeMenu}>Leaderboards</NavLink>
            <NavLink to="/about" onClick={closeMenu}>About us</NavLink>
            <NavLink className="button button-secondary nav-join" to="/games/join" onClick={closeMenu}>
              Join a game
            </NavLink>
            {(!user || user.is_anonymous) && (
              <>
                {!user && (
                  <>
                    <NavLink to="/sign-in" onClick={closeMenu}>Sign in</NavLink>
                    <Link className="button button-primary nav-cta" to="/sign-up" onClick={closeMenu}>
                      Create account <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  </>
                )}
              </>
            )}
            {user && !user.is_anonymous && !profileLoading && (!profile || profileError) && (
              <button className="button button-secondary nav-signout" type="button" onClick={() => void handleSignOut()}>
                <LogOut size={15} aria-hidden="true" /> Sign out
              </button>
            )}
          </nav>
          {user && !user.is_anonymous && (
            <div className="account-menu" ref={accountMenuRef}>
              <button
                className="account-menu-trigger"
                type="button"
                aria-label={`Open account menu for ${profile?.display_name || "your account"}`}
                aria-expanded={accountMenuOpen}
                aria-controls="account-menu-panel"
                onClick={() => setAccountMenuOpen((open) => !open)}
              >
                <ProfileAvatar
                  path={profile?.avatar_url ?? null}
                  name={profile?.display_name || user.email || "Account"}
                  size="small"
                />
              </button>
              {accountMenuOpen && (
                <div className="account-menu-panel" id="account-menu-panel">
                  <div className="account-menu-heading">
                    <ProfileAvatar
                      path={profile?.avatar_url ?? null}
                      name={profile?.display_name || user.email || "Account"}
                      size="small"
                    />
                    <span>{profile?.display_name || "Your profile"}</span>
                  </div>
                  <nav className="account-menu-links" aria-label="Account">
                    <NavLink to="/profile" onClick={closeAccountMenu}><UserRound size={17} aria-hidden="true" /> Profile</NavLink>
                    <NavLink to="/quizzes" onClick={closeAccountMenu}><BookOpen size={17} aria-hidden="true" /> My quizzes</NavLink>
                    <NavLink to="/games" onClick={closeAccountMenu}><Radio size={17} aria-hidden="true" /> Host a quiz</NavLink>
                    <NavLink to="/teams" onClick={closeAccountMenu}><Users size={17} aria-hidden="true" /> My teams</NavLink>
                    {isPlatformAdmin && <NavLink to="/admin" onClick={closeAccountMenu}><Shield size={17} aria-hidden="true" /> Administration</NavLink>}
                    <span className="account-menu-divider" aria-hidden="true" />
                    <label className="account-menu-appearance">
                      <span>Appearance</span>
                      <select
                        aria-label="Appearance"
                        value={preference}
                        onChange={(event) => setPreference(event.target.value as AppearancePreference)}
                      >
                        <option value="system">Device default</option>
                        <option value="light">Light</option>
                        <option value="dark">Dark</option>
                      </select>
                    </label>
                    <NavLink to="/settings" onClick={closeAccountMenu}><Settings size={17} aria-hidden="true" /> Settings</NavLink>
                    <a
                      href={BUG_REPORT_FORM_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={closeAccountMenu}
                    >
                      <Bug size={17} aria-hidden="true" /> Report a bug
                    </a>
                    <button className="account-menu-signout" type="button" onClick={() => void handleSignOut()}>
                      <LogOut size={17} aria-hidden="true" /> Sign out
                    </button>
                  </nav>
                </div>
              )}
            </div>
          )}
        </div>
      </header>
      {signOutError && <ErrorDialog message={signOutError} />}
      <main id="main-content" tabIndex={-1}>
        <Outlet />
      </main>
      <footer className="site-footer">
        <div className="footer-inner">
          <Link className="brand footer-brand" to="/" aria-label="Robotics Quizzes home">
            <img className="brand-logo" src="/robotics-quizzes-logo.jpg" alt="" />
            <span className="brand-name">Robotics<span>Quizzes</span></span>
          </Link>
          <p>Made for teams who learn by building.</p>
          <span className="site-version">Version {APP_VERSION}</span>
        </div>
        <div className="footer-bottom">
          <span>
            Robotics Quizzes is a free community project and is not affiliated with,
            endorsed by, or sponsored by FIRST® or any FIRST® program, including
            FIRST® LEGO® League (FLL), FIRST® Tech Challenge (FTC), and FIRST®
            Robotics Competition (FRC). FIRST®, FLL®, FTC®, and FRC® are registered
            trademarks of FIRST® (<a href="https://www.firstinspires.org" target="_blank" rel="noopener noreferrer">www.firstinspires.org</a>),
            which does not oversee, endorse, or control this project or its content.
          </span>
          <span>© {new Date().getFullYear()} Robotics Quizzes</span>
        </div>
      </footer>
    </>
  );
}
