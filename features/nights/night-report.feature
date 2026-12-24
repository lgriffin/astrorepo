Feature: Know where last night went
  I left the scope out all night. In the morning I want to know how much of it I can use, and what
  the rest went to, without opening every frame.

  @NRP-001 @GRD-004
  Scenario: A night that was mostly cloud
    Given 10 clear lights and then 30 cloudy lights of 60 s
    When I measure the night and open its report
    Then 10 min are usable and 30 min went to "cloud"

  @NRP-005 @NRP-006
  Scenario: Nothing is called usable before it is measured
    Given 5 clear lights and then 0 cloudy lights of 60 s
    When I open the report without measuring
    Then 0 min are usable and 5 min went to "not-measured"

  @NRP-003
  Scenario: The scope stopped for a while
    Given 5 clear lights and then 0 cloudy lights of 60 s
    And 5 more clear lights 45 minutes later
    When I measure the night and open its report
    Then there is one gap of 45 min that is "unexplained"
