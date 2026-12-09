"use client"

import Script from "next/script"
import { usePathname } from "next/navigation"
import { useSyncExternalStore } from "react"
import { FUNNEL_ROOT_DOMAIN } from "@/lib/funnels/types"

// FieldBuilt's own Meta pixel. One pixel across FieldBuilt's funnel
// (page view → form → booking), the same one connected to the GHL calendar.
//
// It does NOT load on client funnels (/f/...): those are a contractor's
// homeowner pages, and their visitors must not land in FieldBuilt's ad data.
// A client's own pixel is fired by the funnel itself (components/funnel).
const META_PIXEL_ID = "782472336366756"

const noSubscribe = () => () => {}

export function MetaPixel() {
  const path = usePathname() ?? ""
  // On a client's funnel domain (<client>.inhomeestimate.com) the page is
  // served at "/", so the path check alone missed it and FieldBuilt's pixel
  // fired on Brian's homeowner page (found Dec 9, 2026). Check the host too,
  // and render nothing until the host is known (server render included).
  const host = useSyncExternalStore(noSubscribe, () => window.location.hostname, () => null)
  if (host === null) return null
  if (host === FUNNEL_ROOT_DOMAIN || host.endsWith(`.${FUNNEL_ROOT_DOMAIN}`)) return null
  if (path === "/f" || path.startsWith("/f/")) return null
  return (
    <>
      <Script id="meta-pixel" strategy="afterInteractive">
        {`
          !function(f,b,e,v,n,t,s)
          {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
          n.callMethod.apply(n,arguments):n.queue.push(arguments)};
          if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
          n.queue=[];t=b.createElement(e);t.async=!0;
          t.src=v;s=b.getElementsByTagName(e)[0];
          s.parentNode.insertBefore(t,s)}(window, document,'script',
          'https://connect.facebook.net/en_US/fbevents.js');
          fbq('init', '${META_PIXEL_ID}');
          fbq('track', 'PageView');
        `}
      </Script>
      <noscript>
        <img
          height="1"
          width="1"
          style={{ display: "none" }}
          src={`https://www.facebook.com/tr?id=${META_PIXEL_ID}&ev=PageView&noscript=1`}
          alt=""
        />
      </noscript>
    </>
  )
}
