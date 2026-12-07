import { useEffect, useState } from "react";
import { platform } from "../../platform";

/**
 * Reactive online/offline state backed by `platform.lifecycle`.
 */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState<boolean>(() => platform.lifecycle.isOnline());

  useEffect(() => {
    setOnline(platform.lifecycle.isOnline());
    return platform.lifecycle.subscribe((event) => {
      if (event.type === "online") setOnline(true);
      else if (event.type === "offline") setOnline(false);
    });
  }, []);

  return online;
}
