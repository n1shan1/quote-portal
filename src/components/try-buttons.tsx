/** Plain forms, so they work before and without any script. */
export const TryButtons = ({ look = "red" }: { look?: string }) => <form action="/demo" method="post" className="try-buttons">
  <button className={`button ${look} only-wide`} name="as" value="both">Try both sides</button>
  <button className={`button ${look} only-narrow`} name="as" value="customer">Be the customer</button>
  <button className="button quiet" name="as" value="owner">See the owner’s page</button>
</form>;
