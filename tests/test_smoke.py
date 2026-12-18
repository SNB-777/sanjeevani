import numpy as np
from ortools.sat.python import cp_model
from sklearn.preprocessing import StandardScaler


def test_cp_sat_runtime():
    model = cp_model.CpModel()
    value = model.new_bool_var("value")
    model.add(value == 1)
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 2
    solver.parameters.num_workers = 1
    assert solver.solve(model) == cp_model.OPTIMAL
    assert solver.value(value) == 1


def test_numeric_runtime():
    values = np.array([[1.0], [3.0]])
    scaled = StandardScaler().fit_transform(values)
    np.testing.assert_allclose(scaled, [[-1.0], [1.0]])
