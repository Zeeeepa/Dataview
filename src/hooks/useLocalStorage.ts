
import React, { useState, useEffect } from 'react';

// Guard function to check if value is safe to stringify
const isSafeToStore = (value: any): boolean => {
    // Basic check: if it looks like a React Event or DOM node, reject it.
    if (value && typeof value === 'object') {
        if (value.nativeEvent || value instanceof Event || (value.constructor && value.constructor.name.includes('Event'))) {
            return false;
        }
        if (value.nodeType || (value instanceof Element) || (value.constructor && value.constructor.name.includes('Element'))) {
            return false;
        }
        // Guard against React Internal keys
        const keys = Object.keys(value);
        if (keys.some(k => k.startsWith('__reactFiber') || k.startsWith('__reactInternal'))) {
            return false;
        }
    }
    return true;
};

export function useLocalStorage<T,>(key: string, initialValue: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [storedValue, setStoredValue] = useState<T>(() => {
    if (typeof window === 'undefined') {
      return initialValue;
    }
    try {
      const item = window.localStorage.getItem(key);
      return item ? JSON.parse(item) : initialValue;
    } catch (error) {
      console.error(error);
      return initialValue;
    }
  });

  useEffect(() => {
    try {
      const valueToStore =
        typeof storedValue === 'function'
          ? (storedValue as (val: T) => T)(storedValue)
          : storedValue;
      
      if (isSafeToStore(valueToStore)) {
          try {
              window.localStorage.setItem(key, JSON.stringify(valueToStore));
          } catch (serializeError) {
              console.warn(`useLocalStorage: Failed to stringify value for key "${key}". It may be circular or too large.`, serializeError);
          }
      } else {
          console.warn(`useLocalStorage: Attempted to store unsafe/circular value for key "${key}". Skipping save.`, valueToStore);
      }
    } catch (error) {
      console.error(`useLocalStorage error saving key "${key}":`, error);
    }
  }, [key, storedValue]);

  return [storedValue, setStoredValue];
}
