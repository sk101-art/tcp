"""Copilot answers must match the UI: 7 business services, real last incident, honest named-service health."""
from server.knowledge.compose import compose_deterministic

SNAP = {
    "as_of": "now",
    "containers": [
        {"name": n, "health": "healthy"}
        for n in ["api-gateway", "auth-service", "order-service", "payment-service", "postgres-db", "redis",
                  "rabbitmq", "grafana", "prometheus", "loki", "shadow-order-service", "shadow-redis"]
    ],
}


def _ask(q):
    return compose_deterministic(
        plan={"intent": "status_now", "depth": 1, "entities": {}},
        sufficiency={"status": "SUFFICIENT", "missing": [], "fresh": True},
        run_record=None, timeline=[], evidence_items=[], snapshot=SNAP, active_run=None, question=q,
    )["answer"]


def test_counts_only_business_services():
    a = _ask("Is anything at risk right now?")
    assert "All 7 business services are healthy" in a
    assert "12" not in a and "20" not in a


def test_named_healthy_service_is_not_called_down():
    a = _ask("Why is api-gateway down?")
    assert a.startswith("api-gateway isn't down")
