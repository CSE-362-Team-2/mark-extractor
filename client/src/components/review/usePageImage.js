import { useEffect, useState } from "react";
import { apiBlob } from "../../api/client.js";

// { url, element, error }: `url` for <img>, `element` (decoded) for a canvas.
// The fields are missing while the page is loading.
export function usePageImage(documentId, number) {
  const path = `/api/documents/${documentId}/pages/${number}`;
  const [image, setImage] = useState({});

  useEffect(() => {
    const controller = new AbortController();
    let url;
    const load = async () => {
      try {
        const blob = await apiBlob(path, { signal: controller.signal });
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        const element = new Image();
        element.src = url;
        await element.decode();
        if (!controller.signal.aborted) setImage({ path, url, element });
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error("Could not load the page image:", err);
        setImage({ path, error: "Could not load the source page." });
      }
    };
    load();
    return () => {
      controller.abort();
      if (!url) return;
      URL.revokeObjectURL(url);
      // Coming back to this page must not show the revoked URL.
      setImage({});
    };
  }, [path]);

  return image.path === path ? image : {};
}
