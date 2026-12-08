import React, { useEffect, useState } from 'react';
import { getConfig } from './config';

export default function BitwardenSetupHelp() {
  const [rejected, setRejected] = useState(false);
  useEffect(() => {
    getConfig().then((config) => setRejected(!!config.rejected));
  }, []);
  return (
    <>
      {rejected && <p><b>Your access token was rejected and removed.</b> Enter a new one.</p>}
      <p>SyncMyCookie needs a Bitwarden Secrets Manager project:</p>
      <ol>
        <li>Open Settings.</li>
        <li>Choose your server, paste an access token and click <b>Connect</b>.</li>
        <li>Pick a project and click <b>Set</b>.</li>
      </ol>
    </>
  );
}
