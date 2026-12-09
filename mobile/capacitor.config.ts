import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.flycompare.app',
  appName: 'FlyCompare',
  webDir: 'dist',
  server: {
    // DEMO-CRITICAL: the phone calls the MacBook over plain HTTP on the LAN.
    // iOS blocks cleartext by default and fails silently — allow it here AND
    // in ios/App/App/Info.plist (see README "iOS App Transport Security").
    cleartext: true,
    allowNavigation: ['192.168.*', '10.*', 'localhost'],
  },
}

export default config
