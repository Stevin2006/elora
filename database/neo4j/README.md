# Neo4j

Nothing to run here. The API creates the two uniqueness constraints on start (`ensure_schema` in `services/api/elora/graph.py`), and the worker fills the graph from PostgreSQL. It can be rebuilt at any time because PostgreSQL is the authority.

The graph holds ids, gender, whether a profile is claimed, network membership and relationship edges. Names and birth dates are never sent to it.
