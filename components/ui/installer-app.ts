// Script de layout du bouton « Installer l'application » (components/ui/InstallerApp.tsx).
/** À placer dans le layout : l'invitation du navigateur arrive souvent avant que le bouton soit affiché. */
export const CAPTER_INSTALLATION = `addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__axsoInstall=e;dispatchEvent(new Event("axso-install"))});addEventListener("appinstalled",function(){window.__axsoInstall=null;dispatchEvent(new Event("axso-install"))});`;
