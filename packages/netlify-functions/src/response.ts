// A job can return nothing at run time despite its type, which is not a failure.
export function isFailedResponse(response: Response | undefined): boolean {
  return response?.ok === false;
}
