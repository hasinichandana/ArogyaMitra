"""Tests for Prometheus /metrics endpoint, dataset prep, and MLflow experiment logging."""

import json


def test_prometheus_metrics_endpoint_and_sanitization(test_client):
    # Generate a couple of requests first
    h = test_client.get("/api/v1/health")
    assert h.status_code == 200
    unauth = test_client.get("/api/v1/auth/me")
    assert unauth.status_code == 401

    res = test_client.get("/metrics")
    assert res.status_code == 200
    body = res.text
    assert "arogyamitra_http_requests_total" in body
    assert "arogyamitra_http_request_duration_seconds" in body
    assert "arogyamitra_http_errors_total" in body
    assert "arogyamitra_app_up 1.0" in body
    assert "Bearer " not in body
    assert "password_hash" not in body


def test_finetuning_dataset_preparation_has_no_group_leakage():
    from ml.prepare_dataset import generate_dataset

    train_rows, val_rows, summary = generate_dataset(val_fraction=0.2, seed=42)
    assert summary["train_pairs"] > 300
    assert summary["val_pairs"] > 50
    train_groups = {r["group_id"] for r in train_rows}
    val_groups = {r["group_id"] for r in val_rows}
    assert train_groups.isdisjoint(val_groups)


def test_mlflow_local_tracking_logs_params_metrics_and_artifact(tmp_path):
    import mlflow

    tracking_uri = f"sqlite:///{(tmp_path / 'mlflow.db').as_posix()}"
    artifact_root = (tmp_path / "mlartifacts").as_uri()
    mlflow.set_tracking_uri(tracking_uri)
    exp_name = "arogyamitra-test-exp"
    if mlflow.get_experiment_by_name(exp_name) is None:
        mlflow.create_experiment(exp_name, artifact_location=artifact_root)
    mlflow.set_experiment(exp_name)

    artifact_file = tmp_path / "eval.json"
    artifact_file.write_text(json.dumps({"recall_at_1": 0.91}), encoding="utf-8")

    with mlflow.start_run(run_name="unit-check") as run:
        mlflow.log_param("base_model", "sentence-transformers/all-MiniLM-L6-v2")
        mlflow.log_metric("recall_at_1", 0.91)
        mlflow.log_artifact(str(artifact_file))
        run_id = run.info.run_id

    logged = mlflow.get_run(run_id)
    assert logged.data.params["base_model"] == "sentence-transformers/all-MiniLM-L6-v2"
    assert logged.data.metrics["recall_at_1"] == 0.91
    assert (tmp_path / "mlartifacts").exists()
