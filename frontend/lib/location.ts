/** The device's position, asked for only when an attendance check or an administrator needs it. */
export function currentPosition(): Promise<{ latitude: number; longitude: number; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext || !navigator.geolocation) return reject(new Error("Location needs a secure (https) connection."));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy }),
      (error) =>
        reject(new Error(
          error.code === error.PERMISSION_DENIED
            ? "Location access is blocked. Allow it for this site in your browser settings, then try again."
            : "Your location couldn't be found. Turn on location services and try again.",
        )),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  });
}
