import httpx


def use_ticket(client: httpx.Client, ticket_id) -> int:
    response = client.post(f"/tickets/{ticket_id}/use")
    return response.status_code
