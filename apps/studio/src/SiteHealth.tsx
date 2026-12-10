const names:Record<string,string>={ready:'Başarılı giriş',retry:'Yeniden deneme','page-left':'Yükleme sırasında ayrılma',watchdog:'Açılış zaman aşımı','module-timeout':'Uygulama başlatılamadı','module-load':'Uygulama dosyası yüklenemedi','script-error':'JavaScript hatası','promise-error':'Asenkron işlem hatası','publication-unreachable':'Yayın bağlantısı kesildi','publication-invalid':'Yayın verisi geçersiz','publication-missing':'Yayın bulunamadı','publication-http':'Yayın HTTP hatası','publication-timeout':'Yayın indirme zaman aşımı','scene-artwork':'Sahne görseli hatası','language-load':'Dil yükleme hatası','unsupported-browser':'Desteklenmeyen tarayıcı',other:'Diğer hata'};
const http=(row:{http_status?:number})=>row.http_status?` · HTTP ${row.http_status}`:'';
const fmt=(n:number)=>new Intl.NumberFormat('tr-TR').format(n);
export default function SiteHealth({data,busy}:{data?:StudioSiteHealth;busy:boolean}){
 const total=(data?.ready??0)+(data?.failure??0);
 return <section className="panel insight-card" aria-label="Site Sağlığı">
  <h3>Site Sağlığı</h3><p className="insight-footnote">Son {data?.days??30} gün · Anonim açılış denemeleri. Başarı oranı yalnız sonucu bildirilen denemeleri kapsar.</p>
  {!data?<p className="insight-empty">{busy?'Veriler alınıyor…':'Tanılama verisi henüz alınamadı.'}</p>:<>
   <div className="insight-metrics"><div><small>Başarılı / başarısız açılış</small><strong>{fmt(data.ready)} / {fmt(data.failure)}</strong><span>Başarı oranı: {total?`%${(100*data.ready/total).toFixed(1)}`:'—'}</span></div><div><small>Yeniden deneme / yarıda ayrılma</small><strong>{fmt(data.retry)} / {fmt(data.abandoned)}</strong><span>Otomatik tekrar: {fmt(data['auto-retry']??0)} · Uygulama çalışırken hata: {fmt(data.runtime)}</span></div></div>
   <h4>Hata nedenleri</h4>{data.reasons.length? <div className="insight-contents">{data.reasons.map(row=><div key={`${row.code}:${row.http_status??0}`}><span>{names[row.code]??row.code}{http(row)}</span><strong>{fmt(row.hits)}</strong></div>)}</div>:<p className="insight-empty">Henüz hata kaydı yok.</p>}
   <h4>Son hata, otomatik tekrar ve yarıda ayrılma grupları</h4><div className="insight-contents">{data.recent.map((row,i)=><div key={i}><span>{row.event==='auto-retry'?'Otomatik tekrar: ':''}{names[row.code]??row.code}{http(row)}<small>{row.browser} {row.major||''} · {row.os} · mühür {row.step}/12 · {row.duration} sn · {new Date(row.last_at.replace(' ','T')+'Z').toLocaleString('tr-TR')}</small></span><strong>{fmt(row.hits)}</strong></div>)}</div>
  </>}
  <p className="insight-footnote">30 günlük saklama. Kimlik, IP, tam kullanıcı aracısı veya hata metni tutulmaz. Sunucuya hiç ulaşamayan cihazlar ölçülemez.</p>
 </section>;
}
