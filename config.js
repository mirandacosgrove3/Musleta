// The only file you edit to connect your own Drive.
// Leave CLIENT_ID empty to run the built-in demo (generated tones, no Google).
window.CONFIG = {
  CLIENT_ID: '521377362513-ku42on1hv9vvvvcbfben41736du18bfh.apps.googleusercontent.com',
  ROOT_FOLDER: 'musleta',   // the Drive folder that holds your project folders (changeable in settings)
  // leave empty: sign-in returns to whatever address you opened the app from.
  // That address must be listed (exactly, capital letters included) under the Google client's Authorized redirect URIs.
  REDIRECT_URI: '',
  // optional: a Google API key + the musleta folder shared as "anyone with the link" = songs stream straight from Google (fastest)
  API_KEY: 'AIzaSyCK6_rKtLOD7aryBQfR6SBucfsA4Dw4Wy4',
  APP_NAME: 'musleta'
};
