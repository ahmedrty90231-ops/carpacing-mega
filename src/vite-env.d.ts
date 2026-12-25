/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** optional own TURN server for WebRTC */
  readonly VITE_TURN_URL?: string;
  readonly VITE_TURN_USER?: string;
  readonly VITE_TURN_PASS?: string;
  /** public web address used for invite links from native builds */
  readonly VITE_PUBLIC_URL?: string;
}
