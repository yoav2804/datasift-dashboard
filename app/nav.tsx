export default function Nav({ on }: { on: string }) {
  const items = [["/", "Calendar"], ["/lists", "List Log"], ["/upload", "Upload"], ["/review", "Shared numbers"], ["/tracker", "Tracker"], ["/cities", "Cities"], ["/skip-trace", "Skip trace"], ["/foreclosure", "Foreclosures"]];
  return (<header><div className="brand">DataSift Ops <span>· St. Louis City, County + St. Charles</span></div>
    <nav>{items.map(([h, l]) => <a key={h} href={h} className={on === l ? "on" : ""}>{l}</a>)}</nav></header>);
}
