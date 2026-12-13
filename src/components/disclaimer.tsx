export function Disclaimer({ className = "" }: { className?: string }) {
  return (
    <p className={`label leading-relaxed ${className}`}>
      Unofficial demo by Sudeep B D. Not affiliated with Ziina. It follows Ziina&apos;s public API documentation and runs against a mock of that API; the bakery, customers and orders are synthetic.
    </p>
  );
}
