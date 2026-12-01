import { useEffect, useState } from 'react';
import { Accuracy, Device } from '@apps-in-toss/web-framework';
import { createLocationController, type LocationSdk, type LocationState } from '../lib/locationController';

export type { LocationState };

const deviceLocationSdk: LocationSdk = {
  getPermission: () => Device.getLocation.getPermission() as Promise<string>,
  openPermissionDialog: () => Device.getLocation.openPermissionDialog(),
  getLocation: async () => {
    const location = await Device.getLocation({ accuracy: Accuracy.Balanced });
    return { lat: location.coords.latitude, lng: location.coords.longitude };
  },
};

export function useLocation() {
  const [state, setState] = useState<LocationState>({ status: 'idle' });
  const [controller] = useState(() => createLocationController(deviceLocationSdk, setState));

  useEffect(() => {
    void controller.restoreIfAllowed();
  }, [controller]);

  return { state, request: controller.request };
}
