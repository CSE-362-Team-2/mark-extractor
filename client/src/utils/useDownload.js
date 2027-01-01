import { useState } from "react";
import { apiBlob } from "../api/client.js";
import { useToast } from "../context/feedback.js";

// { download(path, filename), downloading }. Links cannot send the JWT themselves.
export function useDownload() {
  const toast = useToast();
  const [downloading, setDownloading] = useState(false);

  const download = async (path, filename) => {
    setDownloading(true);
    try {
      const url = URL.createObjectURL(await apiBlob(path));
      const link = window.document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) {
      toast(err.message, { error: true });
    }
    setDownloading(false);
  };
  return { download, downloading };
}
