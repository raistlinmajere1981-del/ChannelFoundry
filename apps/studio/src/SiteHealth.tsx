const names:Record<string,string>={ready:'Başarılı giriş',retry:'Yeniden deneme','page-left':'Yükleme sırasında ayrılma',watchdog:'Açılış zaman aşımı','module-timeout':'Uygulama başlatılamadı','module-load':'Uygulama dosyası yüklenemedi','script-error':'JavaScript hatası','promise-error':'Asenkron işlem hatası','publication-unreachable':'Yayın bağlantısı kesildi','publication-invalid':'Yayın verisi geçersiz','publication-missing':'Yayın bulunamadı','publication-http':'Yayın HTTP hatası','publication-timeout':'Yayın indirme zaman aşımı','scene-artwork':'Sahne görseli hatası','language-load':'Dil yükleme hatası','unsupported-browser':'Desteklenmeyen tarayıcı',other:'Diğer hata'};
const http=(row:{http_status?:number})=>row.http_status?` · HTTP ${row.http_status}`:'';
const stages:Record<string,string>={module:'Uygulamanın hazırlanması',headers:'İlk yayın yanıtı',download:'Yayın indirme',parse:'JSON ayrıştırma',normalize:'Veri normalizasyonu',artwork:'Sahne görselleri',layout:'Yerleşim',decodedBytes:'Açılmış yayın verisi',total:'Toplam giriş'};
const fmt=(n:number)=>new Intl.NumberFormat('tr-TR').format(n);
export default function SiteHealth({data,busy}:{data?:StudioSiteHealth;busy:boolean}){
 const total=(data?.ready??0)+(data?.failure??0);
 return <section className="panel insight-card" aria-label="Site Sağlığı">
  <h3>Site Sağlığı</h3><p className="insight-footnote">Son {data?.days??30} gün · Anonim açılış denemeleri. Başarı oranı yalnız sonucu bildirilen denemeleri kapsar.</p>
  {!data?<p className="insight-empty">{busy?'Veriler alınıyor…':'Tanılama verisi henüz alınamadı.'}</p>:<>
   <div className="insight-metrics"><div><small>Başarılı / başarısız açılış</small><strong>{fmt(data.ready)} / {fmt(data.failure)}</strong><span>Başarı oranı: {total?`%${(100*data.ready/total).toFixed(1)}`:'—'}</span></div><div><small>Yeniden deneme / yarıda ayrılma</small><strong>{fmt(data.retry)} / {fmt(data.abandoned)}</strong><span>Otomatik tekrar: {fmt(data['auto-retry']??0)} · Uygulama çalışırken hata: {fmt(data.runtime)}</span></div></div>
   {!!data.releases?.length && <><h4>Giriş güvenilirliği · Sürüm bazında</h4>
    <p className="insight-footnote">Yalnız sürüm etiketli anonim kayıtlar. Başarı oranı başarılı ve başarısız sonuçlar üzerinden hesaplanır.</p>
    {data.releases.map(release=><details key={release.release} open={data.releases?.length===1}>
      <summary>{release.release} · {release.ready+release.failure?('%'+(100*release.ready/(release.ready+release.failure)).toFixed(1)):'—'} · {fmt(release.start)} başlangıç</summary>
      <p>{fmt(release.ready)} başarılı · {fmt(release.failure)} hata · {fmt(release.abandoned)} ayrılma · {fmt(release.unknown)} tahmini bilinmeyen · {fmt(release.degraded)} ikincil görsel eksikliği</p>
      <div className="insight-contents">{release.reasons.map((r,i)=><div key={i}><span>{names[r.code]??r.code}{http(r)}</span><strong>{fmt(r.hits)}</strong></div>)}</div>
      <h4>İlk hata → son sonuç</h4>
      <div className="insight-contents">{release.recoveries.map((r,i)=><div key={i}><span>{names[r.firstCode]??r.firstCode}{http({http_status:r.firstStatus})} → {names[r.code]??r.code}{http(r)}</span><strong>{fmt(r.hits)}</strong></div>)}</div>
    </details>)}</>}
   {data.performance && <><h4>Giriş performansı · V2</h4>
    <p className="insight-footnote">Aşama ölçümleri V2 ve sonraki istemcilerden gelir; başlangıç toplamı eski istemcileri de içerebilir. Aşama süreleri başarılı açılışlardan, son aktarım denemesinden hesaplanır; aşamalar paralel olabilir.</p>
    <div className="insight-metrics"><div><small>Başlatılan / sonucu bildirilen</small><strong>{fmt(data.performance.starts)} / {fmt(data.performance.reported)}</strong><span>Tahmini bilinmeyen sonuç: {data.performance.unknown===null?'—':fmt(data.performance.unknown)}</span></div>
    <div><small>Otomatik tekrar sonrası başarı / hata</small><strong>{fmt(data.performance.retryReady)} / {fmt(data.performance.retryFailure)}</strong><span>Tekrar sonrası ayrılma: {fmt(data.performance.retryAbandoned)}</span></div></div>
    <div className="insight-contents">{data.performance.stages.map(row=><div key={row.metric}><span>{stages[row.metric]??row.metric}<small>{fmt(row.count)} ölçüm · %90 üst dilim sınırı: {row.metric==='decodedBytes'?fmt(Math.round(row.p90Upper/1024))+' KiB':fmt(row.p90Upper)+' ms'}</small></span><strong>{row.metric==='decodedBytes'?fmt(Math.round(row.average/1024))+' KiB':fmt(row.average)+' ms'}</strong></div>)}</div>
    <p className="insight-footnote">Bilinmeyen sonuç, başlangıç ve sonuç toplamlarının farkıdır; kesin tekil deneme sayısı değildir.</p></>}
   <h4>Hata nedenleri</h4>{data.reasons.length? <div className="insight-contents">{data.reasons.map(row=><div key={`${row.code}:${row.http_status??0}`}><span>{names[row.code]??row.code}{http(row)}</span><strong>{fmt(row.hits)}</strong></div>)}</div>:<p className="insight-empty">Henüz hata kaydı yok.</p>}
   <h4>Son hata, otomatik tekrar ve yarıda ayrılma grupları</h4><div className="insight-contents">{data.recent.map((row,i)=><div key={i}><span>{row.event==='auto-retry'?'Otomatik tekrar: ':''}{names[row.code]??row.code}{http(row)}<small>{row.browser} {row.major||''} · {row.os} · mühür {row.step}/12 · {row.duration} sn · {new Date(row.last_at.replace(' ','T')+'Z').toLocaleString('tr-TR')}</small></span><strong>{fmt(row.hits)}</strong></div>)}</div>
  </>}
  <p className="insight-footnote">30 günlük saklama. Kimlik, IP, tam kullanıcı aracısı veya hata metni tutulmaz. Sunucuya hiç ulaşamayan cihazlar ölçülemez.</p>
 </section>;
}
