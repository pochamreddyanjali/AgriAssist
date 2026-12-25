const AUTH_CHANGED_EVENT = "agriassist:auth-changed";

export const notifyAuthenticationChanged = () => {
  window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
};

export const addAuthenticationChangeListener = (listener) => {
  window.addEventListener(AUTH_CHANGED_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(AUTH_CHANGED_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
};
