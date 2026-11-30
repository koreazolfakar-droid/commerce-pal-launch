/* Dedicated scope: no fetch interception, no cached customer data.
 * Delivery requires an authenticated server push sender and VAPID setup.
 * Never render server payload text on a device lock screen.
 */
self.addEventListener("push",event=>{
  event.waitUntil(self.registration.showNotification("Space Call",{
    body:"لديك رسالة جديدة / You have a new message",
    tag:"space-call-support",
    renotify:false,
    data:{path:"/"}
  }));
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const path=event.notification.data?.path==="/dashboard/messages"?"/dashboard/messages":"/";
    const target=new URL(path,self.location.origin);
    const existing=windows.find(client=>new URL(client.url).origin===self.location.origin && (path==="/" || new URL(client.url).pathname.startsWith("/dashboard")));
    if(existing){if(path!=="/" && new URL(existing.url).pathname!==path) await existing.navigate(target.href);await existing.focus();return;}
    await self.clients.openWindow(target.href);
  })());
});
